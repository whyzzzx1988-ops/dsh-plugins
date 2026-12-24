---
name: ruoyi-role-key-authz-audit
description: 用于排查和修复 RuoYi/sa-token 的角色键与授权判定不一致，包括后台入口按角色误显示、普通管理员误放行、业务管理员调用接口 403、@SaCheckRole 或 StpInterface 判定不符；先实测对齐前端常量、后端注解、库内真实 role_key、两套角色查询与 sa-token 实际集合，再改判定并验证。
whenToUse: 当用户报告 RuoYi 管理后台图标、按钮或列表入口按角色显示异常，普通管理员能看到或调用本应仅超管可用的接口（如免密登录、接管类接口），有权限的账号调用却被 403，或需要修改角色注解、角色常量、角色查询及 SaPermissionImpl 时使用。
---

# RuoYi / sa-token 角色键与授权判定对账

角色键是库内数据，不是源码常量。授权结论必须从配置、SQL、登录态字段、sa-token 实际取用的角色集合一路实测；前端隐藏入口只影响显示，不构成后端授权。以下路径按常见 RuoYi 多模块布局给出，若仓库结构不同，先用 `Get-ChildItem -Recurse` 找到同名文件。

## Steps

### 1. 固定症状、账号和判定点
先记录：复现账号及数字 `user_id`、前端入口、实际调用的后端方法与路径、预期允许的角色。把 `$Backend`、`$Frontend` 设为本次前后端仓库根，`$Res` 设为 `$Backend/ruoyi-admin/src/main/resources`。定位角色判定代码：

```powershell
Get-ChildItem -Path $Backend -Recurse -Include *.java |
  Select-String -Pattern '@SaCheckRole','@SaCheckPermission','getRoleList','isSuperAdmin','isTenantAdmin' -Encoding UTF8 |
  ForEach-Object { "{0}:{1}: {2}" -f $_.Path, $_.LineNumber, $_.Line.Trim() }

Get-ChildItem -Path "$Frontend/src" -Recurse -Include *.vue,*.ts |
  Select-String -Pattern 'roleKey','role-key','hasRole','checkRole','roles' -Encoding UTF8 |
  ForEach-Object { "{0}:{1}: {2}" -f $_.Path, $_.LineNumber, $_.Line.Trim() }
```

打开实际控制器方法，抄下注解或 guard 原始表达式并解析到常量类的字面值，记为 `$AnnotationKey`。打开实际前端入口条件，解析角色常量与读取字段，记为 `$FrontendKey`。此时只收集事实，不下根因结论。

### 2. 分清全量角色查询与已分配角色查询
```powershell
$RoleMapper = "$Backend/ruoyi-modules/ruoyi-system/src/main/resources/mapper/system/SysRoleMapper.xml"
Select-String -Path $RoleMapper -Pattern '<select id="selectRolePermissionByUserId"','<select id="selectRolesByUserId"' -Context 0,24 -Encoding UTF8

$RoleApi = "$Backend/ruoyi-modules/ruoyi-system/src/main/java/org/dromara/system/service/ISysRoleService.java"
Select-String -Path $RoleApi -Pattern 'selectRolePermissionByUserId|selectRolesByUserId' -Context 8,2 -Encoding UTF8
Get-ChildItem "$Backend/ruoyi-modules/ruoyi-system/src/main/java" -Recurse -Filter 'SysRoleServiceImpl.java' | Select-Object -ExpandProperty FullName
```

打开接口、实现和 XML，逐方法记录入参、join、`user_id` 条件、`del_flag`/状态过滤和返回类型。两种查询不可按名字猜：

| 方法 | 实测语义 | 可作什么 |
|---|---|---|
| `selectRolesByUserId` | 在该 RuoYi 版本中返回全量角色目录（用于分配/勾选视图，未分配和已删角色也可能在列表中） | 只作展示与分配候选，不能作为授权依据 |
| `selectRolePermissionByUserId` | 经 `sys_user_role` 关联到该 `user_id`，XML 过滤 `r.del_flag = '0'`，返回该账号已分配的有效角色记录/角色键 | 授权判定的候选权威集合 |

以本仓库 SQL 与接口注释为准并在记录中写明；若实现不同，按实际 SQL 重新分类。不要为了修授权把 `selectRolesByUserId` 改窄，它可能同时供角色分配界面使用。

### 3. 从数据源配置实查库内真实 role_key
先确认激活的 profile 和配置文件，不要打印口令：
```powershell
Get-Content "$Res/application.yml" -Encoding UTF8 | Select-String -Pattern 'active:','profiles:','import:'
Get-ChildItem $Res -Filter 'application*.yml' | Select-Object -ExpandProperty Name
```

从当前 profile 的配置文件（如 `application-dev.yml`）解析 JDBC URL、用户名和口令；若数据源在 import 的其他文件，改传对应文件。使用随附只读探针 [scripts/role_key_probe.py](scripts/role_key_probe.py)，依赖 `pymysql` 与 `PyYAML`；`$SkillDir` 是本技能目录：
```powershell
python (Join-Path $SkillDir 'scripts/role_key_probe.py') `
  --config "$Res/application-dev.yml" `
  --user-id $TargetUserId `
  --annotation-key $AnnotationKey `
  --frontend-key $FrontendKey
```

多个键重复传 `--annotation-key` / `--frontend-key`；只有用户名时改用 `--user-name`。对普通管理员与业务管理员分别运行。探针只执行 SELECT 且在 `START TRANSACTION READ ONLY` 中运行，只输出角色行与集合归属，不输出口令。若工作区已有 `probe_ro*.py`，先读全文确认只读再复用，且同样从数据源配置取值。

必须保留三类原始结果：`sys_role` 全表、目标账号不过滤 `del_flag` 的原始 join（对应用户列表原始角色行）、目标账号过滤 `r.del_flag = '0'` 的有效已分配集合。结论之前先看这些真实 `role_key`；连不上库时只能标注“静态推断、库值未验证”，写明依据文件，不能声称库内实际值，也不能只抄注解常量下结论。

### 4. 对齐角色事实与用户列表投影
| 核对项 | 证据 | 要回答的问题 |
|---|---|---|
| 后端注解/guard | 控制器注解或 helper 实现、常量类 | 期望哪个 role_key？多个值时 OR 还是 AND？ |
| 库内真实值 | 探针的 `sys_role`、原始分配、有效分配 | 目标账号实际被分配的有效 role_key 是什么？注解常量在库内存在吗？ |
| 两套角色查询 | mapper XML、接口注释、实现 | 授权链路用了全量还是已分配？ |
| 前端角色常量 | 页面常量、入口显示条件 | 前端期望哪个键，是否与后端和库一致？ |
| 用户列表投影 | 列表 SQL、resultMap、VO、前端行字段 | 接口是否真的把该行角色键返回给前端，字段名是否对得上？ |

列表投影重点检查：
```powershell
$UserMapper = "$Backend/ruoyi-modules/ruoyi-system/src/main/resources/mapper/system/SysUserMapper.xml"
Select-String -Path $UserMapper -Pattern 'selectUserVo','role_key','<collection','<resultMap' -Context 4,12 -Encoding UTF8

$UserPage = "$Frontend/src/pages/system/user/index.vue"
Select-String -Path $UserPage -Pattern 'roleKey','roles','userList','v-if','const ' -Context 3,5 -Encoding UTF8
```

从控制器/服务一路看到列表接口的实际响应字段。若 SQL 没选 `r.role_key`、resultMap 没映射到角色集合、VO 没序列化该字段，或前端读取了不存在的属性，则入口条件拿到空值/错值，入口误显示或误隐藏直接由此造成，应修列表投影或读取字段。注意 `role_key` 是授权标识，`role_name` 是显示名，两者不能互比。

### 5. 追到登录态与 sa-token 真正取用的集合
```powershell
$LoginService = "$Backend/ruoyi-admin/src/main/java/org/dromara/web/service/SysLoginService.java"
Select-String -Path $LoginService -Pattern 'buildLoginUser','setRoles','setRolePermission','getRolePermission','selectRole' -Context 8,4 -Encoding UTF8

$SaPerm = "$Backend/ruoyi-common/ruoyi-common-satoken/src/main/java/org/dromara/common/satoken/core/service/SaPermissionImpl.java"
Get-Content $SaPerm -Encoding UTF8

$LoginHelper = "$Backend/ruoyi-common/ruoyi-common-satoken/src/main/java/org/dromara/common/satoken/utils/LoginHelper.java"
Select-String -Path $LoginHelper -Pattern 'getRoles','getRolePermission','isSuperAdmin','isTenantAdmin' -Context 5,8 -Encoding UTF8
```

完整阅读 `SysLoginService.buildLoginUser` 与 `SaPermissionImpl.getRoleList`，画出实际数据流：
`角色查询 → loginUser 的具体字段 → SaPermissionImpl/helper 读取的具体 getter → sa-token 判定`。
分别记录 `loginUser.setRoles(...)` 与 `loginUser.setRolePermission(...)` 的数据来源，再看 `getRoleList` 到底读哪一个；若判定走 `LoginHelper.isSuperAdmin` 等 helper，也追到其角色集合来源。`@SaCheckRole` 由 sa-token 的 `StpInterface.getRoleList` 取角色，不能因为某个 setter 名字像权限就假定它被使用。

判定规则：授权只认可“该账号有效且已分配的角色键”。若 `getRoleList` 取到了全量角色目录，普通管理员只要目录里存在特权键就可能继承特权并放行任意目标；若取到的是有效已分配集合但注解常量写错键，则会出现有权限账号 403。两种现象都要以这条数据流为准，不凭症状猜。

### 6. 按证据修改判定
1. **收回授权数据源**：让喂给 `SaPermissionImpl.getRoleList` 及管理员 helper（如 `isSuperAdmin`/`isTenantAdmin`）的集合只来自有效已分配角色，即 `selectRolePermissionByUserId` 所代表的查询链。`selectRolesByUserId` 的全量目录只留给分配界面/展示，不能包含未分配或已删角色作为授权依据。修改 `loginUser` 字段前先 grep 所有 getter 调用方，保证 `buildLoginUser` 与 `SaPermissionImpl` 一致。
2. **对齐后端期望键**：把注解常量或 guard 中的期望值改成库里实际有效已分配的 `role_key`；通常以库值为准改常量。若业务决定改库值，则提供明确迁移并同步所有引用，不能只改单处。核对多角色注解的 OR/AND 语义与业务意图一致。
3. **对齐前端与投影**：前端入口常量/读取字段改用列表接口实际返回的角色键；列表 SQL 选 `r.role_key`、resultMap 映射、VO 序列化和页面访问字段一条链修通。前端隐藏只是体验，后端 guard 必须独立拒绝。若改动前端，执行仓库现有构建或类型检查并确认成功。

### 7. 做正反验证
在受影响后端模块补或改单测，至少覆盖：普通管理员仅分配普通角色但全量目录含特权键时，`getRoleList` 不含特权键且特权操作被拒；分配了真实有效特权键的账号获准；仅未分配或已删的特权角色不放行。用仓库现有 Maven wrapper 或：
```powershell
mvn -pl ruoyi-admin -am "-Dtest=$TestClass" -Dsurefire.failIfNoSpecifiedTests=false test
```

测试后必须打开新生成的报告，不只看退出码：
```powershell
Get-ChildItem "$Backend/ruoyi-admin/target/surefire-reports" -Filter '*.txt' |
  Sort-Object LastWriteTime -Descending | Select-Object -First 3 FullName,LastWriteTime
Get-ChildItem "$Backend/ruoyi-admin/target/surefire-reports" -Filter '*.txt' |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1 | Get-Content -Encoding UTF8
```

确认文件名对应目标测试类、时间戳是本次、`Tests run` 非零且 `Failures: 0, Errors: 0`。随后用真实账号重放：普通管理员调用特权接口应被拒（403 或预期拒绝）且不产生目标会话/接管副作用；业务管理员用有效目标调用应通过角色门禁，不再因角色键 403。若后续业务校验仍报错，与角色 403 分开记录。核对普通管理员用户列表响应中角色键字段真实存在且正确，入口隐藏；有权限账号入口显示。

## Pitfalls
- 把注解或前端常量当库内事实。实测中常量写的管理员键与库内 `role_key` 可以不同；必须先只读查库。
- 按方法名猜语义。`selectRolesByUserId` 是全量角色目录，`selectRolePermissionByUserId` 才是按用户已分配且未删除的角色；只看名字容易用反。
- 把全量角色喂给 sa-token。未分配、已删角色也会进入角色列表，普通管理员可能据此通过特权判定，造成任意目标放行。
- 只修前端图标。按钮藏了接口仍可直调；只修后端判定又可能留下入口误显示。两侧都要对账。
- 只核对 `setRolePermission`，却没看 `SaPermissionImpl.getRoleList` 实际读的字段；也可能 helper 实际读的是 `loginUser.roles`。
- 漏查用户列表投影。SQL 没返回 `role_key`、resultMap/VO 字段缺失或前端读错属性，会让入口条件失真。
- 把原始 join 当授权集合。原始行便于复现列表（含已删角色），授权必须按 mapper 的 `del_flag = '0'` 等过滤；若项目有租户或数据权限拦截，补上同等条件再比较，别把全局重名键当同一角色。
- 直接把 `selectRolesByUserId` 改成只返回已分配角色，可能破坏分配界面；应在正确调用方选用已分配查询。
- 探针输出口令或执行写操作；只读探针不得打印密码，诊断阶段不 UPDATE/INSERT/DELETE。探针报错就贴原始异常修依赖或占位符，不退回猜测。
- 看到 Maven exit code 0 或目录里有旧报告就宣布通过；Surefire 报告可能过期，也可能因 `-Dtest` 不匹配实际跑了零个用例。

## Verification
- [ ] 已给出普通管理员、业务管理员的注解常量、前端常量、库内真实 `role_key` 及两套查询语义的对照，值来自实际文件与只读探针。
- [ ] `buildLoginUser` 与 `SaPermissionImpl.getRoleList`（及实际 guard helper）确认只使用有效已分配角色；全量目录不进入授权。
- [ ] 用户列表响应确实返回正确的角色标识字段，前端入口按它显示。
- [ ] 负控：普通管理员即使全量目录含特权键也调用失败；未分配/已删角色不授权。正控：真实已分配特权账号通过角色门禁。
- [ ] 目标单测报告为本次生成且用例数非零、零失败零错误；改前端时现有构建/类型检查通过。
