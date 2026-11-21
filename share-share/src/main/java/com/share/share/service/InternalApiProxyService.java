package com.share.share.service;

import com.share.common.api.ErrorCode;
import com.share.common.exception.BizException;
import com.share.common.util.CryptoUtil;
import com.share.common.util.JsonUtil;
import com.share.share.entity.ShareApi;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import javax.crypto.spec.SecretKeySpec;
import java.net.InetAddress;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * 把其他系统的内网 HTTP 接口转发为平台外网接口。
 * <p>目标地址在保存和调用时都会校验：只允许 http/https，拒绝链路本地地址和云元数据地址。
 * 对方系统发给本平台的令牌放在上游请求头里加密保存，不回传给外网调用方。</p>
 */
@Slf4j
@Service
public class InternalApiProxyService {

    private static final int MAX_BODY = 2_000_000;
    private static final Set<String> BLOCKED_HEADERS = Set.of(
            "host", "content-length", "transfer-encoding", "connection",
            "x-app-key", "x-app-secret");

    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();

    @Value("${share.crypto.key:share-exchange-local-crypto-key-change-me}")
    private String cryptoKey;

    private volatile SecretKeySpec secretKey;

    public record ProxyCall(int status, String body, long costMs) {
    }

    /** 保存前校验内网地址。 */
    public void validateTarget(String url) {
        URI uri = parse(url);
        assertAllowed(uri);
    }

    /** 加密上游请求头。空对象表示不附加请求头。 */
    public String sealHeaders(String plainJson) {
        Map<String, String> headers = parseHeaders(plainJson);
        return CryptoUtil.encrypt(JsonUtil.toJson(headers), key());
    }

    public ProxyCall forward(ShareApi api, Map<String, Object> params) {
        String method = api.getHttpMethod() == null || api.getHttpMethod().isBlank()
                ? "GET" : api.getHttpMethod().trim().toUpperCase(Locale.ROOT);
        if (!"GET".equals(method) && !"POST".equals(method)) {
            throw new BizException(ErrorCode.BAD_REQUEST, "内网代理目前支持 GET 和 POST");
        }
        URI target = "GET".equals(method) ? withQuery(parse(api.getUpstreamUrl()), params) : parse(api.getUpstreamUrl());
        assertAllowed(target);
        int timeout = api.getUpstreamTimeoutMs() == null ? 15000 : api.getUpstreamTimeoutMs();
        timeout = Math.min(Math.max(timeout, 1000), 60000);
        HttpRequest.Builder builder = HttpRequest.newBuilder(target)
                .timeout(Duration.ofMillis(timeout))
                .header("Accept", "application/json");
        openHeaders(api.getUpstreamHeaders()).forEach(builder::header);
        Map<String, Object> bodyParams = params == null ? Map.of() : params;
        if ("POST".equals(method)) {
            builder.header("Content-Type", "application/json;charset=UTF-8");
            builder.POST(HttpRequest.BodyPublishers.ofString(JsonUtil.toJson(bodyParams), StandardCharsets.UTF_8));
        } else {
            builder.GET();
        }
        long start = System.currentTimeMillis();
        try {
            HttpResponse<String> response = httpClient.send(builder.build(),
                    HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            String body = response.body() == null ? "" : response.body();
            if (body.length() > MAX_BODY) {
                throw new BizException(ErrorCode.BUSINESS, "内网接口响应超过 2MB");
            }
            return new ProxyCall(response.statusCode(), body, System.currentTimeMillis() - start);
        } catch (BizException e) {
            throw e;
        } catch (Exception e) {
            log.warn("内网接口转发失败 host={} err={}", target.getHost(), e.getMessage());
            throw new BizException(ErrorCode.BUSINESS, "内网接口不可达: " + target.getHost());
        }
    }

    private Map<String, String> openHeaders(String sealed) {
        if (sealed == null || sealed.isBlank()) {
            return Map.of();
        }
        try {
            String json = CryptoUtil.decrypt(sealed, key());
            return parseHeaders(json);
        } catch (BizException e) {
            throw e;
        } catch (RuntimeException e) {
            throw new BizException(ErrorCode.BUSINESS, "内网请求头无法读取，请重新保存");
        }
    }

    private Map<String, String> parseHeaders(String plainJson) {
        if (plainJson == null || plainJson.isBlank()) {
            return Map.of();
        }
        Map<String, Object> raw;
        try {
            raw = JsonUtil.fromJson(plainJson, new com.fasterxml.jackson.core.type.TypeReference<Map<String, Object>>() {
            });
        } catch (RuntimeException e) {
            throw new BizException(ErrorCode.BAD_REQUEST, "上游请求头需要是 JSON 对象，例如 {\"Authorization\":\"Bearer 令牌\"}");
        }
        if (raw == null) {
            return Map.of();
        }
        Map<String, String> headers = new LinkedHashMap<>();
        for (Map.Entry<String, Object> entry : raw.entrySet()) {
            String name = entry.getKey() == null ? "" : entry.getKey().trim();
            if (!name.matches("[A-Za-z0-9-]{1,64}")) {
                throw new BizException(ErrorCode.BAD_REQUEST, "上游请求头名称不合法: " + name);
            }
            if (BLOCKED_HEADERS.contains(name.toLowerCase(Locale.ROOT))) {
                throw new BizException(ErrorCode.BAD_REQUEST, "上游请求头不能使用: " + name);
            }
            String value = entry.getValue() == null ? "" : String.valueOf(entry.getValue());
            if (value.indexOf('\r') >= 0 || value.indexOf('\n') >= 0) {
                throw new BizException(ErrorCode.BAD_REQUEST, "上游请求头不能包含换行");
            }
            if (value.length() > 2000) {
                throw new BizException(ErrorCode.BAD_REQUEST, "上游请求头过长: " + name);
            }
            headers.put(name, value);
        }
        if (JsonUtil.toJson(headers).length() > 8000) {
            throw new BizException(ErrorCode.BAD_REQUEST, "上游请求头总长度超出限制");
        }
        return headers;
    }

    private URI parse(String url) {
        if (url == null || url.isBlank()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "请填写内网接口地址");
        }
        String text = url.trim();
        if (text.length() > 500) {
            throw new BizException(ErrorCode.BAD_REQUEST, "内网接口地址过长");
        }
        URI uri;
        try {
            uri = URI.create(text);
        } catch (Exception e) {
            throw new BizException(ErrorCode.BAD_REQUEST, "内网接口地址不合法");
        }
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        if (!"http".equals(scheme) && !"https".equals(scheme)) {
            throw new BizException(ErrorCode.BAD_REQUEST, "内网地址只支持 http 或 https");
        }
        if (uri.getHost() == null || uri.getHost().isBlank()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "内网接口地址缺少主机名");
        }
        if (uri.getUserInfo() != null) {
            throw new BizException(ErrorCode.BAD_REQUEST, "请把对方令牌写到上游请求头，不要放在地址里");
        }
        return uri;
    }

    private URI withQuery(URI base, Map<String, Object> params) {
        if (params == null || params.isEmpty()) {
            return base;
        }
        StringBuilder query = new StringBuilder();
        if (base.getRawQuery() != null && !base.getRawQuery().isBlank()) {
            query.append(base.getRawQuery());
        }
        for (Map.Entry<String, Object> entry : params.entrySet()) {
            if (entry.getKey() == null || entry.getKey().isBlank() || entry.getValue() == null) {
                continue;
            }
            if (query.length() > 0) {
                query.append('&');
            }
            query.append(URLEncoder.encode(entry.getKey(), StandardCharsets.UTF_8));
            query.append('=');
            query.append(URLEncoder.encode(String.valueOf(entry.getValue()), StandardCharsets.UTF_8));
        }
        String raw = base.toString();
        int hash = raw.indexOf('#');
        if (hash >= 0) {
            raw = raw.substring(0, hash);
        }
        int question = raw.indexOf('?');
        if (question >= 0) {
            raw = raw.substring(0, question);
        }
        try {
            return URI.create(raw + "?" + query);
        } catch (Exception e) {
            throw new BizException(ErrorCode.BAD_REQUEST, "转发参数无法拼到内网地址上");
        }
    }

    private void assertAllowed(URI uri) {
        String host = uri.getHost().toLowerCase(Locale.ROOT);
        if ("metadata.google.internal".equals(host) || host.endsWith(".metadata.google.internal")) {
            throw new BizException(ErrorCode.BAD_REQUEST, "不允许代理云元数据地址");
        }
        InetAddress[] addresses;
        try {
            addresses = InetAddress.getAllByName(host);
        } catch (Exception e) {
            throw new BizException(ErrorCode.BAD_REQUEST, "内网接口主机无法解析: " + host);
        }
        for (InetAddress address : addresses) {
            if (address.isLinkLocalAddress() || address.isMulticastAddress() || address.isAnyLocalAddress()) {
                throw new BizException(ErrorCode.BAD_REQUEST, "不允许代理该内网地址");
            }
            byte[] bytes = address.getAddress();
            if (bytes.length == 4 && (bytes[0] & 0xFF) == 169 && (bytes[1] & 0xFF) == 254) {
                throw new BizException(ErrorCode.BAD_REQUEST, "不允许代理链路本地地址");
            }
        }
    }

    private SecretKeySpec key() {
        SecretKeySpec local = secretKey;
        if (local == null) {
            local = CryptoUtil.deriveKey(cryptoKey);
            secretKey = local;
        }
        return local;
    }
}
