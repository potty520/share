package com.share.catalog.dto;

import lombok.Getter;
import lombok.Setter;

/**
 * 目录物化请求：按数据项在目标库建物理表，并回写挂接信息。
 */
@Getter
@Setter
public class MaterializeRequest {

    /** 目标数据源 ID，必须是已启用的数据库类数据源 */
    private Long sourceId;

    /** 物理表名；为空时按资源编码生成 */
    private String tableName;

    /** 表已存在时是否删除后重建 */
    private Boolean replace;

    /** 是否把各数据项的样例值写入一行 */
    private Boolean withSample;
}
