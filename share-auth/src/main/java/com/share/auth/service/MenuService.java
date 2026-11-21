package com.share.auth.service;

import com.share.auth.dto.LoginResponse;
import com.share.common.constant.PermissionConstants;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/**
 * 前端菜单服务：按用户权限过滤菜单，服务端下发保证“看不到即调不通”。
 */
@Service
public class MenuService {

    private record MenuDef(String key, String path, String name, String title, String icon, String permission) {
    }

    /** 与前端路由一一对应的菜单定义（工作台无需权限）。路径必须等于页面 path。 */
    private static final List<MenuDef> MENUS = List.of(
            new MenuDef("dashboard", "/dashboard", "Dashboard", "工作台", "HomeFilled", null),
            new MenuDef("catalog", "/catalog", "Catalog", "数据目录", "Files", PermissionConstants.CATALOG_READ),
            new MenuDef("catalog-manage", "/catalog-manage", "CatalogManage", "编目管理", "Tickets", PermissionConstants.CATALOG_WRITE),
            new MenuDef("datasource", "/datasource", "Datasource", "数据源管理", "Coin", PermissionConstants.DATASOURCE_READ),
            new MenuDef("task", "/task", "Task", "交换任务", "Refresh", PermissionConstants.TASK_READ),
            new MenuDef("quality", "/quality", "Quality", "数据质量", "DataAnalysis", PermissionConstants.QUALITY_READ),
            new MenuDef("approval", "/approval", "Approval", "申请审批", "Stamp", PermissionConstants.APPROVAL_APPLY),
            new MenuDef("share-api", "/share-api", "ShareService", "共享服务", "Connection", PermissionConstants.SHARE_READ),
            new MenuDef("security", "/security", "Security", "安全管控", "Lock", PermissionConstants.SECURITY_READ),
            new MenuDef("file", "/file", "FileExchange", "文件交换", "FolderOpened", PermissionConstants.FILE_READ),
            new MenuDef("audit", "/audit", "Audit", "安全审计", "Document", PermissionConstants.AUDIT_READ),
            new MenuDef("monitor", "/monitor", "Monitor", "监控告警", "Monitor", PermissionConstants.MONITOR_READ),
            new MenuDef("agent", "/agent", "Agent", "前置节点", "Cpu", PermissionConstants.AGENT_READ),
            new MenuDef("message", "/message", "Message", "消息中心", "Bell", PermissionConstants.NOTIFY_READ),
            new MenuDef("user", "/user", "UserManage", "用户与权限", "User", PermissionConstants.USER_READ)
    );

    /**
     * 计算用户可见菜单。
     *
     * @param permissions 已授予权限集合
     * @param admin       是否管理员（全部菜单可见）
     */
    public List<LoginResponse.Menu> menusFor(Set<String> permissions, boolean admin) {
        List<LoginResponse.Menu> result = new ArrayList<>();
        for (MenuDef def : MENUS) {
            boolean visible = admin || def.permission() == null
                    || (permissions != null && permissions.contains(def.permission()));
            if (visible) {
                result.add(new LoginResponse.Menu(def.key(), def.path(), def.name(), def.title(), def.icon(),
                        def.permission(), List.of()));
            }
        }
        return result;
    }

    /** 全部菜单标识（用于前端兜底展示）。 */
    public List<String> allKeys() {
        return MENUS.stream().map(MenuDef::key).toList();
    }
}
