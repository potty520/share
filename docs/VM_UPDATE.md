# 共享交换系统虚拟机部署手册

本手册用于更新已安装共享交换系统的 Rocky Linux 虚拟机。当前虚拟机是 `192.168.43.128`，应用由 systemd 服务 `share-exchange.service` 管理，应用包位于 `/opt/share-exchange/share-exchange.jar`。浏览器访问 [共享交换系统门户](http://192.168.43.128:8080/)。

## 1 准备环境

- Windows 主机安装 PowerShell 7、Node.js、npm、OpenSSH 客户端。构建完整版 JAR 时还需要 JDK 17 和 Maven。
- Linux 虚拟机已有可用的 Java、Python 3、systemd 和业务数据库。部署账号需要能直接以 root 登录，或能以 `sudo -n` 运行部署命令。
- 首次连接时，先通过虚拟机控制台核实 SSH 主机指纹，再用 OpenSSH 将该主机登记到本机 `known_hosts`。下面的脚本会校验已登记的主机指纹。
- 在预计可以短暂中断门户访问的时间执行部署。升级脚本需要可用磁盘空间同时保存旧 JAR、待发布 JAR 和备份。

## 2 更新门户前端

在仓库根目录运行以下 PowerShell 命令。使用已授权的密钥时，可在命令末尾加 `-IdentityFile` 和密钥文件路径。使用账号口令时，在 OpenSSH 提示中输入。

```powershell
pwsh -File ./scripts/deploy-vm.ps1 -SshTarget root@192.168.43.128
```

脚本构建 `share-web/dist`，通过 SSH 上传静态资源，并以当前运行的 JAR 为基础生成新包。它先备份旧 JAR，再原子替换应用包并重启服务。成功标准是 systemd 服务处于 active、`/api/health` 返回 UP，并且服务器实际提供的首页与 JavaScript 入口和新包一致。新版启动或校验失败时，脚本恢复备份并再次验证旧版。

## 3 更新完整应用

后端代码有变化时，在本机构建包含当前门户的完整 JAR。发布含数据库结构变动的版本前，先备份数据库并核对该版本的迁移与回退步骤。

```powershell
./scripts/build-web.cmd
mvn -DskipTests clean package
pwsh -File ./scripts/deploy-vm.ps1 -SshTarget root@192.168.43.128 -JarPath ./share-app/target/share-exchange.jar
```

`-JarPath` 将指定的可执行 JAR 整包上传。它适用于后端升级，也适用于重新发布指定的历史应用包。

## 4 验收与回退

在 Windows 验证应用健康状态。

```powershell
(Invoke-RestMethod 'http://192.168.43.128:8080/api/health').data.status
```

浏览器重新加载门户并登录，检查功能分组、列表页返回工作台，以及详情页返回相应列表。

如需查看服务故障或历史备份，在虚拟机执行以下命令。

```bash
systemctl is-active share-exchange
journalctl -u share-exchange -n 80 --no-pager
ls -lt /opt/share-exchange/backups/share-exchange-*.jar
```

部署成功后若发现业务问题，选择部署输出 `Backup:` 对应的 JAR。可将它取回本机，再通过第 3 节的 `-JarPath` 重新发布。选择备份时按文件名中的 UTC 时间核对版本。
