package com.share.catalog.service;

import com.share.catalog.dto.CatalogVO;
import com.share.catalog.dto.MaterializeRequest;
import com.share.catalog.entity.CatalogItem;
import com.share.catalog.entity.CatalogResource;
import com.share.catalog.entity.DataSource;
import com.share.catalog.repository.CatalogItemRepository;
import com.share.catalog.repository.CatalogResourceRepository;
import com.share.catalog.repository.DataSourceRepository;
import com.share.catalog.support.CatalogAssembler;
import com.share.catalog.support.SourceTypes;
import com.share.common.api.ErrorCode;
import com.share.common.exception.BizException;
import com.share.common.jdbc.JdbcConnectorSupport;
import com.share.common.util.CryptoUtil;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.crypto.spec.SecretKeySpec;
import java.sql.Connection;
import java.sql.DatabaseMetaData;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Properties;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 目录物化（把逻辑数据项落成目标库物理表）。
 * <p>只接受数据库类数据源。建表成功后回写目录的数据源和表名，不改变发布状态。</p>
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class MaterializeService {

    private static final Pattern IDENTIFIER = Pattern.compile("^[A-Za-z_][A-Za-z0-9_]{0,63}$");
    private static final Pattern VARCHAR = Pattern.compile("(?i)^(VARCHAR|CHAR)\\s*\\(\\s*(\\d+)\\s*\\)$");
    private static final Pattern DECIMAL = Pattern.compile("(?i)^(DECIMAL|NUMERIC)\\s*\\(\\s*(\\d+)\\s*,\\s*(\\d+)\\s*\\)$");

    private final CatalogResourceRepository catalogRepository;
    private final CatalogItemRepository itemRepository;
    private final DataSourceRepository dataSourceRepository;
    private final CatalogAssembler assembler;

    @Value("${share.crypto.key:share-exchange-local-crypto-key-change-me}")
    private String cryptoKey;

    private volatile SecretKeySpec secretKey;

    @Transactional
    public Map<String, Object> materialize(Long catalogId, MaterializeRequest request) {
        if (request == null || request.getSourceId() == null) {
            throw new BizException(ErrorCode.BAD_REQUEST, "请选择目标数据源");
        }
        CatalogResource catalog = catalogRepository.findByIdAndDeletedFalse(catalogId)
                .orElseThrow(() -> new BizException(ErrorCode.CATALOG_NOT_FOUND));
        List<CatalogItem> items = itemRepository.findByCatalogIdAndDeletedFalseOrderBySortNoAscIdAsc(catalogId);
        if (items.isEmpty()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "目录没有数据项，无法物化");
        }
        DataSource source = dataSourceRepository.findByIdAndDeletedFalse(request.getSourceId())
                .orElseThrow(() -> new BizException(ErrorCode.NOT_FOUND, "数据源不存在"));
        if (source.getStatus() != null && "DISABLED".equalsIgnoreCase(source.getStatus())) {
            throw new BizException(ErrorCode.BAD_REQUEST, "数据源已停用");
        }
        SourceTypes.SourceTypeDef typeDef = SourceTypes.of(source.getSourceType());
        if (!"DB".equals(typeDef.getCategory()) || !JdbcConnectorSupport.isJdbcDatabase(source.getSourceType())) {
            throw new BizException(ErrorCode.BAD_REQUEST, "只能物化到数据库类数据源");
        }

        String tableName = resolveTableName(request.getTableName(), catalog);
        List<ColumnDef> columns = toColumns(items);
        boolean replace = Boolean.TRUE.equals(request.getReplace());
        boolean withSample = request.getWithSample() == null || request.getWithSample();

        String url = JdbcConnectorSupport.buildUrl(source.getSourceType(), source.getHost(),
                source.getPort(), source.getDbName(), source.getJdbcUrl());
        if (url == null || url.isBlank()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "数据源缺少主机或 JDBC 连接串");
        }
        loadDriver(source.getSourceType());

        boolean existed;
        boolean created;
        int sampleRows;
        String ddl;
        Properties props = connectionProps(source);
        DriverManager.setLoginTimeout(8);
        try (Connection connection = DriverManager.getConnection(url, props)) {
            existed = tableExists(connection, tableName);
            if (existed && !replace) {
                throw new BizException(ErrorCode.BAD_REQUEST,
                        "物理表已存在：" + tableName + "，可勾选重建或更换表名");
            }
            ddl = buildCreateDdl(source.getSourceType(), tableName, columns);
            try (Statement statement = connection.createStatement()) {
                if (existed) {
                    statement.execute("drop table " + quote(source.getSourceType(), tableName));
                }
                statement.execute(ddl);
            }
            created = true;
            sampleRows = withSample ? insertSample(connection, source.getSourceType(), tableName, columns) : 0;
        } catch (BizException e) {
            throw e;
        } catch (Exception e) {
            throw new BizException(ErrorCode.BAD_REQUEST, "物化失败：" + summarize(e));
        } finally {
            DriverManager.setLoginTimeout(0);
        }

        catalog.setSourceId(source.getId());
        catalog.setSourceType(source.getSourceType());
        catalog.setTableName(tableName);
        catalogRepository.save(catalog);
        log.info("目录已物化 catalogId={} table={} sourceId={} sampleRows={}",
                catalogId, tableName, source.getId(), sampleRows);

        CatalogVO detail = assembler.toDetailVO(catalog);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("catalogId", catalogId);
        result.put("resourceCode", catalog.getResourceCode());
        result.put("resourceName", catalog.getResourceName());
        result.put("sourceId", source.getId());
        result.put("sourceName", source.getSourceName());
        result.put("sourceType", source.getSourceType());
        result.put("tableName", tableName);
        result.put("replaced", existed);
        result.put("created", created);
        result.put("columnCount", columns.size());
        result.put("sampleRows", sampleRows);
        result.put("status", catalog.getStatus());
        result.put("attach", detail.getAttach());
        return result;
    }

    private void loadDriver(String sourceType) {
        String driverClass = JdbcConnectorSupport.driverClass(sourceType);
        if (driverClass == null) {
            return;
        }
        try {
            Class.forName(driverClass);
        } catch (ClassNotFoundException e) {
            throw new BizException(ErrorCode.BAD_REQUEST, "JDBC 驱动未安装：" + driverClass);
        }
    }

    private Properties connectionProps(DataSource source) {
        Properties props = new Properties();
        if (source.getUsername() != null && !source.getUsername().isBlank()) {
            props.setProperty("user", source.getUsername().trim());
        }
        String password = decryptPassword(source.getPasswordCipher());
        if (password != null) {
            props.setProperty("password", password);
        }
        return props;
    }

    private String decryptPassword(String cipher) {
        if (cipher == null || cipher.isBlank()) {
            return null;
        }
        if (secretKey == null) {
            secretKey = CryptoUtil.deriveKey(cryptoKey);
        }
        return CryptoUtil.decrypt(cipher, secretKey);
    }

    private List<ColumnDef> toColumns(List<CatalogItem> items) {
        List<ColumnDef> columns = new ArrayList<>();
        for (CatalogItem item : items) {
            String name = item.getFieldName() == null ? "" : item.getFieldName().trim();
            if (!IDENTIFIER.matcher(name).matches()) {
                throw new BizException(ErrorCode.BAD_REQUEST, "数据项字段名不合法：" + name);
            }
            boolean duplicated = columns.stream().anyMatch(c -> c.name.equalsIgnoreCase(name));
            if (duplicated) {
                throw new BizException(ErrorCode.BAD_REQUEST, "数据项字段名重复：" + name);
            }
            String comment = item.getFieldComment() == null ? "" : item.getFieldComment().trim();
            columns.add(new ColumnDef(name, sqlType(item.getFieldType()), comment, item.getSampleValue()));
        }
        return columns;
    }

    private String resolveTableName(String requested, CatalogResource catalog) {
        String raw = requested == null ? "" : requested.trim();
        if (raw.isEmpty() && catalog.getTableName() != null && IDENTIFIER.matcher(catalog.getTableName().trim()).matches()) {
            raw = catalog.getTableName().trim();
        }
        if (raw.isEmpty()) {
            String code = catalog.getResourceCode() == null ? "resource" : catalog.getResourceCode();
            raw = "cat_" + code.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9_]", "_");
            raw = raw.replaceAll("_+", "_");
            if (raw.length() > 64) {
                raw = raw.substring(0, 64);
            }
            if (!IDENTIFIER.matcher(raw).matches()) {
                raw = "cat_resource_" + catalog.getId();
            }
        }
        if (!IDENTIFIER.matcher(raw).matches()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "表名不合法：" + raw);
        }
        return raw;
    }

    private String sqlType(String fieldType) {
        String raw = fieldType == null ? "" : fieldType.trim();
        if (raw.isEmpty() || "STRING".equalsIgnoreCase(raw)) {
            return "VARCHAR(255)";
        }
        if ("TEXT".equalsIgnoreCase(raw) || "CLOB".equalsIgnoreCase(raw)) {
            return "TEXT";
        }
        Matcher varchar = VARCHAR.matcher(raw);
        if (varchar.matches()) {
            int length = Integer.parseInt(varchar.group(2));
            if (length < 1 || length > 4000) {
                throw new BizException(ErrorCode.BAD_REQUEST, "字段长度超出范围：" + raw);
            }
            return varchar.group(1).toUpperCase(Locale.ROOT) + "(" + length + ")";
        }
        Matcher decimal = DECIMAL.matcher(raw);
        if (decimal.matches()) {
            int precision = Integer.parseInt(decimal.group(2));
            int scale = Integer.parseInt(decimal.group(3));
            if (precision < 1 || precision > 38 || scale < 0 || scale > precision) {
                throw new BizException(ErrorCode.BAD_REQUEST, "数值精度不合法：" + raw);
            }
            return decimal.group(1).toUpperCase(Locale.ROOT) + "(" + precision + "," + scale + ")";
        }
        return switch (raw.toUpperCase(Locale.ROOT)) {
            case "INT", "INTEGER" -> "INT";
            case "BIGINT", "LONG" -> "BIGINT";
            case "SMALLINT" -> "SMALLINT";
            case "DATE" -> "DATE";
            case "DATETIME", "TIMESTAMP" -> "DATETIME";
            case "DOUBLE" -> "DOUBLE";
            case "FLOAT" -> "FLOAT";
            case "BOOLEAN", "BOOL" -> "BOOLEAN";
            case "TEXT", "CLOB" -> "TEXT";
            default -> throw new BizException(ErrorCode.BAD_REQUEST, "不支持的字段类型：" + raw);
        };
    }

    private String buildCreateDdl(String sourceType, String tableName, List<ColumnDef> columns) {
        StringBuilder ddl = new StringBuilder("create table ");
        ddl.append(quote(sourceType, tableName)).append(" (");
        for (int i = 0; i < columns.size(); i++) {
            if (i > 0) {
                ddl.append(", ");
            }
            ColumnDef column = columns.get(i);
            ddl.append(quote(sourceType, column.name)).append(' ').append(column.sqlType);
            if (!column.comment.isEmpty() && supportsColumnComment(sourceType)) {
                ddl.append(" comment '").append(column.comment.replace("'", "''")).append('\'');
            }
        }
        ddl.append(')');
        if ("MYSQL".equalsIgnoreCase(sourceType)) {
            ddl.append(" engine=InnoDB default charset=utf8mb4");
        }
        return ddl.toString();
    }

    private int insertSample(Connection connection, String sourceType, String tableName, List<ColumnDef> columns)
            throws Exception {
        List<ColumnDef> valued = columns.stream().filter(c -> c.sample != null && !c.sample.isBlank()).toList();
        if (valued.isEmpty()) {
            return 0;
        }
        StringBuilder sql = new StringBuilder("insert into ").append(quote(sourceType, tableName)).append(" (");
        for (int i = 0; i < valued.size(); i++) {
            if (i > 0) {
                sql.append(", ");
            }
            sql.append(quote(sourceType, valued.get(i).name));
        }
        sql.append(") values (").append("?,".repeat(valued.size()));
        sql.setLength(sql.length() - 1);
        sql.append(')');
        try (PreparedStatement statement = connection.prepareStatement(sql.toString())) {
            for (int i = 0; i < valued.size(); i++) {
                statement.setString(i + 1, valued.get(i).sample.trim());
            }
            statement.executeUpdate();
        }
        return 1;
    }

    private boolean tableExists(Connection connection, String tableName) throws Exception {
        DatabaseMetaData meta = connection.getMetaData();
        for (String candidate : List.of(tableName, tableName.toLowerCase(Locale.ROOT), tableName.toUpperCase(Locale.ROOT))) {
            try (ResultSet tables = meta.getTables(connection.getCatalog(), null, candidate, new String[]{"TABLE"})) {
                if (tables.next()) {
                    return true;
                }
            }
        }
        return false;
    }

    private boolean supportsColumnComment(String sourceType) {
        String type = sourceType == null ? "" : sourceType.toUpperCase(Locale.ROOT);
        return "MYSQL".equals(type) || "DM".equals(type);
    }

    private String quote(String sourceType, String identifier) {
        String type = sourceType == null ? "" : sourceType.toUpperCase(Locale.ROOT);
        if ("SQLSERVER".equals(type)) {
            return "[" + identifier + "]";
        }
        if ("POSTGRESQL".equals(type) || "ORACLE".equals(type) || "HIVE".equals(type)) {
            return "\"" + identifier + "\"";
        }
        return "`" + identifier + "`";
    }

    private String summarize(Exception e) {
        String message = e.getMessage();
        if (message == null || message.isBlank()) {
            message = e.getClass().getSimpleName();
        }
        return message.length() > 240 ? message.substring(0, 240) : message;
    }

    private record ColumnDef(String name, String sqlType, String comment, String sample) {
    }
}
