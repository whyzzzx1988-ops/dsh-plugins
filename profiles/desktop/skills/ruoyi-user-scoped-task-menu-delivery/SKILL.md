---
name: ruoyi-user-scoped-task-menu-delivery
description: 在 RuoYi 管理后台新增或排查“仅当前登录人已办任务”独立菜单入口时使用，覆盖工作台快捷入口与统计跳转、前后端路由和查询标识分流、按登录用户及完成状态限定的 Mapper 查询、唯一排序键稳定分页、菜单与角色授权 SQL 迁移，以及实库回读、新旧口径计数对照、后端编译和前端类型检查验收。
whenToUse: 当用户要求在 RuoYi 审批后台新增“已办任务 / 我的已办”菜单，把工作台快捷方式或统计卡片的跳转与数量改到新入口，反馈新版已办比旧版少或同秒办理记录翻页重复、漏行，或需要执行并验收菜单、角色授权 SQL 时加载。
---

# RuoYi 当前用户限定任务菜单交付

目标：保留旧的全量已办入口不变，新增独立的任务入口。新入口的路由、查询标识、服务端用户范围和完成状态过滤、稳定排序、菜单授权必须形成一条可验证链路。

执行时把以下占位符替换成从仓库与测试库查到的事实：

- `<OLD_ROUTE_NAME>` / `<NEW_ROUTE_NAME>`、`<OLD_QUERY_KEY>` / `<NEW_QUERY_KEY>`、`<OLD_LIST_SELECT>` / `<NEW_LIST_SELECT>`。
- `<MAIN_TABLE>`、`<MAIN_PK>`、`<PARTICIPANT_TABLE>`、`<COMPLETION_STATE_FIELD>`、`<HANDLED_TIME_FIELD>`。
- `<COMPLETION_STATUS>` 必须取自后端状态常量。不要把具体公司的库名、账号、密码、角色 ID 或业务状态码值写进技能、源码注释、日志或提交物。

## Steps

1. **固定改动边界与基线。** 在前端根和对应后端模块分别查看工作区，记录已经存在的未提交改动，不回滚无关文件。

   ```powershell
   $webRoot = '<WEB_ROOT>'; $mgrRoot = '<BACKEND_ROOT>'
   git -C $webRoot status --short; git -C $mgrRoot status --short
   git -C $webRoot diff --stat; git -C $mgrRoot diff --stat
   Get-ChildItem $webRoot/src -Recurse -Include *.ts,*.vue |
     Select-String -Pattern '<OLD_ROUTE_NAME>|<OLD_QUERY_KEY>'
   ```

   记下旧路由名、旧查询标识、共用页面组件、工作台快捷方式与计数入口。确定新的独立路由名、查询标识、权限标识和菜单标题；新标识不得复用旧标识来表达不同口径。

2. **先查真实数据，不猜菜单 ID、组件路径或角色范围。** 用本地测试库连接做只读探查，凭据只从本地密钥或会话环境读取。先找父菜单并完整读取兄弟菜单与角色授权：

   ```sql
   SHOW CREATE TABLE sys_menu;
   SHOW CREATE TABLE sys_role_menu;
   SHOW CREATE TABLE sys_role;
   SELECT menu_id, menu_name, parent_id, path, component, perms, menu_type,
          order_num, visible, status, icon
   FROM sys_menu
   WHERE menu_name = '<审批目录名>' OR path = '<父目录路径>';
   SELECT * FROM sys_menu WHERE menu_id = <PARENT_ID> OR parent_id = <PARENT_ID>
   ORDER BY parent_id, order_num, menu_id;
   SELECT r.role_id, r.role_key, r.role_name
   FROM sys_role r JOIN sys_role_menu rm ON rm.role_id = r.role_id
   WHERE rm.menu_id = <REFERENCE_MENU_ID> ORDER BY r.role_id;
   ```

   保存父目录行、旧已办兄弟菜单全行、其已有角色集合。旧菜单授权集合只作为候选；最终授哪些角色按需求确认，尤其复核名称看似无关的角色。若表含租户、状态或删除标记列，以 `SHOW CREATE TABLE` 的实际结构为准。

3. **读后端状态常量、参与人表与主表关联。** 先定位旧查询的完整 SQL，再读它引用的 `<include>` 与 `resultMap`。

   ```powershell
   Get-ChildItem $mgrRoot/<MODULE_SRC> -Recurse -Include *.java,*.xml |
     Select-String -Pattern '<OLD_LIST_SELECT>|searchConditions|getUserId|LoginHelper|SecurityUtils'
   ```

   明确五项事实：服务端从哪个认证助手取当前用户；参与人表的办理人列、状态列、办理时间列、流程实例关联列；主表唯一键；旧查询如何把参与人记录关联到主表或流程实例。办理状态可能位于参与人记录而不是业务主表，不要拿单据状态冒充办理状态，也不要自创关联表达式；若旧查询用类型转换关联（例如把数值流程实例号转为字符串），沿用已验证的表达式并留意索引。状态字面量以代码常量或枚举为准。

4. **后端加独立分支，新范围由服务端决定。** 查询对象保留旧键并新增新键；服务层 switch 保留旧分支，在新分支调用新 Mapper 方法，把当前认证用户 ID 与界面筛选参数一起传入：

   ```text
   case '<OLD_QUERY_KEY>' -> 原有 <OLD_LIST_SELECT>，不改 SQL、不改权限、不改口径
   case '<NEW_QUERY_KEY>' -> <NEW_LIST_SELECT>(params, 服务端当前用户 ID)
   ```

   新 Mapper 方法为动态筛选与用户参数加明确 `@Param`，新 `<select id='<NEW_LIST_SELECT>'>` 同时限定：当前办理用户等于服务端传入的 ID，且办理状态等于代码里的完成状态。禁止从请求体、查询参数、请求头或前端表单读取用户 ID 作为范围依据。

   查询形状如下，列名、聚合与关联都按第 2、3 步落到真实 schema：

   ```sql
   -- 示意，不可原样运行
   SELECT a.<MAIN_PK>, ..., p.<HANDLED_TIME_FIELD>
   FROM <MAIN_TABLE> a
   JOIN (<当前用户且已完成状态的规范化参与人记录>) p
     ON <与旧查询一致的流程实例关联表达式>
   WHERE <原有 searchConditions 业务筛选>
   ORDER BY p.<HANDLED_TIME_FIELD> DESC, a.<MAIN_PK> DESC
   ```

   若同一用户在同一流程实例上可能有多条已完成的参与人记录，先定义取哪一条（通常按完成时间与参与人记录唯一键取最近一次），用派生表或分组收敛成每个主记录一行，避免 JOIN 放大行数。列表先按办理时间倒序，再按结果粒度唯一的键（通常是主表主键，必要时用完整唯一组合）倒序；只按办理时间排序不合格。列表和计数必须使用同一个范围：优先抽 `<sql>` 片段共享 FROM、JOIN、WHERE，计数用 `COUNT(DISTINCT a.<MAIN_PK>)` 或对已去重派生表计数。若分页插件自动生成 count，确认它从同一列表语句派生并在验收中对照实际总数。旧查询保持原样。

5. **前端加独立路由并贯通页面模式、接口和工作台。** 在旧已办路由旁新增同级路由，沿用相同父布局、布局组件和页面组件，只换独立 `path`、`name`、标题与必要的菜单元数据；旧路由原样保留。菜单表中的路径、组件、权限标识必须与这个路由一致。

   ```text
   {
     path: '<NEW_PATH>',
     name: '<NEW_ROUTE_NAME>',
     component: () => import('<与旧已办相同的页面组件>'),
     meta: { title: '<新标题>', ...按现有路由约定 }
   }
   ```

   共用页面按 `route.name === '<NEW_ROUTE_NAME>'` 增加 `isNewRoute`，发请求时带 `<NEW_QUERY_KEY>`。逐处审查旧路由条件：筛选项、列、查看/审批操作、详情跳转等凡新旧两入口应共用的，改为 `isOldRoute || isNewRoute`；只属于旧口径的保持仅旧路由生效。不要只改请求标识而漏掉 `v-if` 或按钮分支。同步更新 API 入参类型与查询联合类型。工作台快捷卡片标题、跳转路由和统计数字所用查询标识全部指向新入口；旧全量查询入口仍留原处。全局搜索旧路由名、旧查询键和工作台组件，确认无残留跳转。新用图标必须存在于项目已安装的图标集。

6. **落版本化菜单与角色授权 SQL 迁移。** 放到项目既定的版本化 SQL 更新目录。从第 2 步结果取已解析的父 ID、旧兄弟行和已审批角色清单；新菜单 ID 按项目 ID 规则分配并预检未占用。复制旧兄弟行的列约定，调整标题、排序、路径、权限标识、图标与路由查询值，`menu_type` 等类型值沿用项目约定。以下是幂等模板，尖括号与列清单必须替换：

   ```sql
   -- <VERSION>_<SLUG>.sql；每个 -- 后保留空格
   SET @parent_id := <RESOLVED_PARENT_ID>;
   SET @alloc_menu_id := <UNUSED_ALLOCATED_MENU_ID>;
   START TRANSACTION;
   INSERT INTO sys_menu (<从 SHOW CREATE TABLE 得到的完整列清单>)
   SELECT @alloc_menu_id, '<新菜单名>', @parent_id, <ORDER_NUM>,
          '<新路由相对路径>', '<与前端一致的组件>', ..., '<C 等类型>',
          '<VISIBLE>', '<STATUS>', '<新权限标识>', '<已确认图标>', <其余列按旧行约定>
   FROM DUAL
   WHERE @parent_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM sys_menu WHERE menu_id = @alloc_menu_id)
     AND NOT EXISTS (SELECT 1 FROM sys_menu WHERE parent_id = @parent_id AND path = '<新路由相对路径>');
   SET @new_menu_id := (SELECT menu_id FROM sys_menu
                        WHERE parent_id = @parent_id AND path = '<新路由相对路径>' LIMIT 1);
   INSERT INTO sys_role_menu (role_id, menu_id)
   SELECT r.role_id, @new_menu_id
   FROM sys_role r
   WHERE r.role_key IN (<已审批的 ROLE_KEY 列表；若项目以 ID 授权则改用 ID 列表>)
     AND @new_menu_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM sys_role_menu rm
                     WHERE rm.role_id = r.role_id AND rm.menu_id = @new_menu_id);
   COMMIT;
   ```

   按真实表结构补必填列与角色启用/未删除过滤。新菜单挂在确认过的父目录下，与旧兄弟同组件但路径、权限标识独立。角色授权只写已批准集合，不自动把候选角色全授，也不改动旧角色授权。若 `sys_role_menu` 有复合主键，`NOT EXISTS` 已保证可重跑；不要用会吞掉其他错误的忽略手段。保留按 `@new_menu_id` 清理两张表对应新行的撤销说明，实际清理先经确认。

7. **用引号感知的执行器落库。** MySQL 的 `--` 注释后必须有空白；驱动逐句执行整份脚本时，注释和语句切分常导致失败。不要直接 `text.split(';')`，也不要粗暴 `split('--')[0]`，后者会破坏字符串里的 `--`。生成的纯 DML 迁移可用下面逻辑先令牌化再执行；含存储过程或自定义 DELIMITER 的脚本改用成熟迁移客户端。

   ```python
   import os
   import pymysql

   NL = chr(10)
   def split_sql(text):
       stmts, buf, quote, i = [], [], None, 0
       while i < len(text):
           ch = text[i]
           nxt = text[i + 1] if i + 1 < len(text) else ''
           if quote:
               buf.append(ch)
               if ch == quote:
                   if nxt == quote:
                       buf.append(nxt); i += 2; continue
                   quote = None
               i += 1; continue
           if ch in (chr(39), chr(34), chr(96)):
               quote = ch; buf.append(ch); i += 1; continue
           if ch == '-' and nxt == '-' and (i + 2 == len(text) or text[i + 2].isspace()):
               while i < len(text) and text[i] != NL: i += 1
               continue
           if ch == '#':
               while i < len(text) and text[i] != NL: i += 1
               continue
           if ch == '/' and nxt == '*':
               j = text.find('*/', i + 2)
               if j < 0: raise ValueError('unterminated block comment')
               i = j + 2; continue
           if ch == ';':
               if ''.join(buf).strip(): stmts.append(''.join(buf).strip())
               buf = []; i += 1; continue
           buf.append(ch); i += 1
       if quote: raise ValueError('unterminated quote')
       if ''.join(buf).strip(): stmts.append(''.join(buf).strip())
       return stmts

   sql_text = open('<MIGRATION_FILE>', encoding='utf-8').read()
   conn = pymysql.connect(host=os.environ['DB_HOST'], port=int(os.environ.get('DB_PORT', '3306')),
       user=os.environ['DB_USER'], password=os.environ['DB_PASSWORD'],
       database=os.environ['DB_NAME'], charset='utf8mb4', autocommit=False)
   try:
       with conn.cursor() as cur:
           for n, stmt in enumerate(split_sql(sql_text), 1):
               cur.execute(stmt)
               print(n, cur.rowcount, stmt.splitlines()[0][:120])
       conn.commit()
   except Exception:
       conn.rollback(); raise
   finally:
       conn.close()
   ```

   执行输出保存到临时证据文件，保留每条 rowcount。脚本从环境变量取凭据，不把口令写入临时脚本。

8. **实库回读迁移，而不是只检查脚本文字。** 用新菜单 ID 查询 `sys_menu`，联查 `sys_role_menu` 与 `sys_role`，并统计同父同路径行数：

   ```sql
   SELECT * FROM sys_menu WHERE menu_id = <NEW_MENU_ID>;
   SELECT rm.role_id, r.role_key, r.role_name
   FROM sys_role_menu rm JOIN sys_role r ON r.role_id = rm.role_id
   WHERE rm.menu_id = <NEW_MENU_ID> ORDER BY rm.role_id;
   SELECT COUNT(*) AS duplicate_path_rows FROM sys_menu
   WHERE parent_id = <PARENT_ID> AND path = '<新路由相对路径>';
   ```

   对照第 2 步基线：父 ID 正确、标题/排序/路径/组件/权限/可见与状态符合预期、同父同路径仅一行、授权角色集合恰为批准集合、旧兄弟行与其授权未被改动。重跑一次迁移，确认不产生第二行或重复授权。把实际返回行作为证据，不把脚本内容当成回读结果。

9. **先在静态层验证 Mapper XML 与注册关系。** 在连库执行新查询前，解析 XML 并核对语句 ID、重复 ID 与 `<include refid>` 是否都有定义：

   ```python
   import xml.etree.ElementTree as ET
   root = ET.parse('<MAPPER_XML>').getroot()
   tags = ('sql', 'select', 'insert', 'update', 'delete')
   declared = [e.attrib['id'] for t in tags for e in root.findall('.//' + t) if 'id' in e.attrib]
   assert len(declared) == len(set(declared)), 'duplicate statement id'
   assert '<NEW_LIST_SELECT>' in declared, 'new select not registered in XML'
   for inc in root.findall('.//include'):
       ref = inc.attrib['refid'].split('.')[-1]
       assert ref in declared, 'missing include: ' + ref
   print('XML well-formed; statements:', len(declared), 'new select: OK')
   ```

   同时确认 Mapper 接口声明了同名方法、参数绑定正确，服务层新分支确会调用它。XML 不合法或方法没注册时，后面的实库报错不是 SQL 逻辑问题。

10. **在目标测试库实跑新查询并做新旧口径对照。** 从最终 Mapper 渲染或提取 SQL，展开静态 include，绑定服务端用户 ID 与代码中的完成状态；动态筛选分支走 MyBatis 集成测试或真实接口，不手写一套近似 SQL 冒充 Mapper 实跑。若独立探针需要重建 SQL，保留生成后的 SQL 文本并与 XML 对照。用同一个用户的真实 ID 分别跑旧分支和新分支，比较去重后的业务主键集合与计数：

    ```text
    user | old_count | new_count | old - new | new_not_in_old
    有差异且已核对的用户 | ... | ... | ... | 0
    无差异用户           | ... | ... | 0   | 0
    ```

    必须断言 `new_not_in_old == 0`、`new_count <= old_count`、`new_count == len(new_id_set)`。旧的全量已办查询按原口径运行，通常不按办理状态过滤；新查询在服务端额外限定当前办理用户和已完成办理状态，所以同用户的新集合应是旧集合子集。若子集关系不成立，先查关联、用户范围与状态，不能靠改计数掩盖。挑选至少一个有数量差的用户、一个无差用户，再记录实际执行的 SQL、计数、ID 集合差与输出。

11. **把数量差异逐层归因，不先怪分页或前端。** 对同用户按旧、新 SQL 的真实 FROM、JOIN、WHERE 做分层计数：

    - 原始参与人记录按状态分组计数与去重流程实例数，确认状态字段有哪些实际取值，以及完成状态过滤排除了哪些记录。
    - 把当前用户已完成状态的不同流程实例左联主表，统计找不到主记录的数量。缺失主记录只解释参与人侧记录与列表/计数之间的缺口，或在旧查询含此类行时的差异；不能笼统说成前端没显示。
    - 统计原始 JOIN 行数、去重主键数、新列表行数。原始行数大于去重主键数是关联一对多放大，应在查询中收敛，不是分页问题。
    - 取 `old_ids - new_ids`，逐 ID 回查该用户在这些流程实例上的参与人状态与主记录存在性。因非完成状态被排除的记为状态过滤；由缺失主记录造成的单列；若已完成记录存在却仍缺失，检查用户条件、规范化取舍和业务筛选。

    只有以上项目仍不能解释计数与未分页列表不一致时，才检查 count 与 list 的过滤条件漂移。分页只改变每页取哪些行，不改变总数；页面标题或前端缓存不能解释服务端计数差。

12. **实跑连续分页，证明同秒记录不重不漏。** 先确认最终 `ORDER BY` 在办理时间之后有结果粒度唯一键，再选一个有同秒办理记录的用户做真实 `LIMIT/OFFSET` 翻页。可按办理时间分组找并列最多的用户，并在同一只读事务快照中翻页，避免验收期间新审批写入造成漂移。

    - 全量覆盖：用固定页大小（例如 100，行数大可放大）从偏移 0 翻到总数。逐页取主键，检查每页长度符合剩余行数，汇总 `rows == distinct == count`，且所有页的主键并集等于不分页列表主键集合；重复数 `rows - distinct` 与缺失数 `count - distinct` 都为 0。
    - 并列边界：若全量覆盖的页大小没有切开最大同秒组，选更小页大小（例如 `min(20, 并列组大小 - 1)`，至少为 1），对并列组所在页及其前后连续页翻页，核对跨页没有重复、并集等于直接查该段的结果。也可对整个用户用小组大小完整翻页。
    - 稳定性：重复同一页序列，主键顺序应一致。输出总页数、总行数、去重行数、重复数、缺失数、并列组大小与示例页首尾主键，全部写入证据。

    只验证列表总数或只看前几条不能证明完整翻页；只按同秒办理时间排序也不能证明稳定。

13. **离线编译后端模块并检查退出码。** 用本机确认可解析的 Maven settings；若某个 settings 的 XML 注释里出现 `--`，Maven 会报 settings 无法解析，不要继续用它。核对 `JAVA_HOME`、模块路径与 settings 后执行：

    ```powershell
    $env:JAVA_HOME = '<JDK_ROOT>'
    $mvn = Join-Path '<MAVEN_HOME>' 'bin/mvn.cmd'
    Push-Location $mgrRoot
    try {
      & $mvn -s '<VALID_SETTINGS_XML>' -o -pl '<MODULE_PATH>' compile '-DskipTests' '-Dmaven.test.skip=true'
      Write-Host ('mvn exit=' + $LASTEXITCODE)
      if ($LASTEXITCODE -ne 0) { throw 'Maven compile failed' }
    } finally { Pop-Location }
    ```

    PowerShell 下把 `-D` 参数整体加引号，避免被拆成独立参数。检查 `BUILD SUCCESS` 与退出码 0；依赖模型警告不等于失败，离线缺包则保留原始日志并据实报告未通过原因。

14. **前端类型检查看退出码，并区分改动与既有错误。** 在确认依赖已安装的前端根执行：

    ```powershell
    Push-Location $webRoot
    try {
      $env:NODE_OPTIONS = '--max-old-space-size=4096'
      npx vue-tsc --noEmit
      Write-Host ('vue-tsc exit=' + $LASTEXITCODE)
      if ($LASTEXITCODE -ne 0) { throw 'vue-tsc failed' }
    } finally { Pop-Location }
    ```

    空输出不等于成功，必须有明确退出码。若存在诊断，先保留基线报告并只把改动文件或由改动类型引发的新错误算作本次回归；不能把所有错误都笼统称为既有问题。有既有错误时在结果里列出准确数量和相关文件，新引入错误修到 0；能在干净基线复跑时优先用独立工作树取得可对照报告。

15. **收口与证据包。** 两端运行 `git diff --check`、`git diff --stat` 并审阅实际 diff，确认只包含目标链路，无凭据、临时日志、探测脚本误入仓库。最终交付至少附：改动文件与要点；迁移执行 rowcount 与实库菜单/角色回读；新旧查询计数及同用户子集断言；状态、缺失主记录、关联放大的分层归因；并列组和连续翻页统计；Maven 与 `vue-tsc` 退出码。缺哪项就明说未验证，不用脚本存在或代码已改替代运行结果。

## Pitfalls

- **只改前端或信任前端用户 ID。** 新查询必须由后端认证用户和完成状态共同限定，前端仅负责选择独立入口与查询标识。
- **复用旧路由、旧菜单或旧权限表达新语义。** 会改变旧全量已办入口的可见范围与口径；新路由、新查询键、新权限标识独立，旧条目不动。
- **只改请求键，漏改页面分支。** 旧路由条件控制的筛选项、列、按钮、详情动作会让新入口缺功能或串行为；全局搜索并逐处判断新旧是否共用。
- **只改快捷方式，漏改统计跳转。** 工作台卡片名称、路由和计数查询键必须同时指向新入口。
- **把只按时间排序当完成。** 同秒批量办理时页边界会漂移；必须追加结果粒度唯一键，并实际翻完全部页验证。
- **JOIN 放大或 count 与 list 范围不同。** 同一流程多条参与记录会重复主键，多个筛选副本会漂移；先收敛派生行、共享范围片段，再断言计数等于去重列表数。
- **未核对状态与关联就解释差异。** 办理完成状态、主表单据状态、当前节点状态可能不是一个字段；缺失主记录、非完成状态、关联放大各有独立探针与计数。
- **直接逐句执行带注释的 SQL。** `--` 后的注释规则、字符串内分号与 PowerShell 的引号处理都可能让脚本或参数失真；用引号感知切分器，Maven 的 `-D` 参数加引号。
- **拿坏 settings 当代码失败。** XML 注释里的 `--` 会让 Maven 在解析 settings 时失败；换成经确认可用的 settings，再判断模块编译。
- **只看脚本或看空输出就宣布通过。** 迁移必须实库回读，XML 必须解析并核对注册，编译与类型检查必须记录非零/零退出码。

## Verification

交付前逐项过门槛并保留证据：

- [ ] 旧全量入口的路由、菜单、权限、查询分支与口径未被修改；新入口有独立路由、查询键、服务端分支。
- [ ] 新查询的用户 ID 来自服务端认证，完成状态来自代码常量；同用户满足 `new_ids ⊆ old_ids` 且计数相等。
- [ ] 数量差已用实库数据分解到状态过滤、缺失主记录或 JOIN 放大等原因，而不是推测分页或前端。
- [ ] 最终排序为办理时间倒序加唯一键倒序；连续分页与全量/计数覆盖同一集合，零重复、零缺失、顺序可重复。
- [ ] 迁移已在目标测试库执行并回读：父菜单、路径、组件、权限、唯一性、角色集合正确，旧兄弟行不变，重跑幂等。
- [ ] Mapper XML 良构、新语句与 include 已注册；新查询实际在目标测试库执行并保留 SQL、结果及新旧计数对照。
- [ ] 后端模块编译退出码 0，前端类型检查退出码 0；若存在基线既有错误，明确区分并证明本次改动未新增错误。
