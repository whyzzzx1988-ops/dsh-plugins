# 预设值（presets）

每个占位符给出 Vue / Java / 通用 三套预设值。用户自己写的答案优先于预设；只有用户明确选择某个预设标签时才取对应值。

| 占位符 | 中文名 | Vue 预设 | Java 预设 | 通用预设 |
|---|---|---|---|---|
| TARGET_SCENE | 目标场景 | 前端 Vue 代码审查场景 | Java 后端代码审查场景 | 代码审查场景 |
| TECH_STACK | 技术栈名称 | Vue | Java 后端 | 目标技术栈 |
| TECH_STACK_ITEMS | 技术栈清单 | Vue 2 或 Vue 3、Composition API 或 Options API、TypeScript、Vite/Webpack、Vue Router、Pinia/Vuex、UI 组件库、测试框架等 | JDK、Spring Boot、MyBatis/MyBatis-Plus、Sa-Token、数据库、MQ、缓存等 | 草稿明确给出的语言、框架、版本等 |
| TECH_STACK_PENDING_LABEL | 待确认标注 | 技术栈/版本待确认 | 技术栈/版本待确认 | 技术栈/版本待确认 |
| REVIEW_TYPES | 审查类型 | 单个 .vue 文件、单个组件/组合式函数、MR/PR diff、页面或模块变更、状态管理专项、性能专项、安全与权限专项、TypeScript 类型专项、可访问性专项或架构评审 | 单个文件、完整方法、MR/PR diff、模块或接口变更、安全专项、性能/SQL 专项、事务与并发专项、重构评审或架构评审 | 单个文件、单个函数/方法、MR/PR diff、模块或接口变更、安全专项、性能专项、专项评审或架构评审 |
| REVIEW_TARGET_FIELDS | 审查对象字段 | 文件路径、组件名、diff/分支/commit、路由或页面路径 | 文件路径、类/方法名、diff/分支/commit、接口路径 | 文件路径、类/函数名、diff/分支/commit、接口路径 |
| RELATED_CONTEXT_FIELDS | 相关上下文 | 相关接口/状态/配置 | 相关配置与数据库表/索引 | 相关配置与依赖 |
| HARD_CONSTRAINTS | 硬约束 | 不能改的组件 API、浏览器兼容范围、依赖版本限制、禁止项 | 不能改的接口、兼容性要求、版本限制、禁止项 | 不能改的接口、兼容性要求、版本限制、禁止项 |
| REVIEW_DIMENSIONS | 审查维度 | 模板与指令正确性（v-for key、v-if/v-for 共用、事件修饰符）、响应式正确性（ref/reactive 使用、解构丢响应式、computed 副作用、watch/watchEffect 清理）、生命周期与副作用清理（定时器、事件监听、订阅、异步请求竞态）、组件通信与类型（props/emits 声明、v-model、provide/inject）、状态管理规范（Pinia/Vuex 直接改 state、持久化）、路由与权限控制、性能（不必要的重渲染、大列表、懒加载、shallowRef/v-memo）、安全（v-html 注入、token 存储、权限校验）、TypeScript 类型与可维护性 | 业务正确性与边界条件、空指针与异常处理、事务边界与回滚、并发与线程安全、SQL 注入与参数化、索引与慢查询、接口兼容与权限校验、日志与敏感信息泄露、资源泄漏与性能、可维护性 | 正确性与边界条件、错误处理、并发与资源管理、安全与权限、性能、可维护性 |
| LOCATION_FORMAT | 问题定位格式 | 文件与行号或组件/函数名 | 文件与行号或类/方法 | 文件与行号或函数/方法名 |
| PRESERVE_IDENTIFIERS | 须保留标识 | 组件 API 与事件名 | 类名、方法名、接口与字段 | 接口与字段名 |
| FORBIDDEN_FABRICATION_ITEMS | 禁止编造项 | 文件、组件名、props/emits 签名、行号、调用链、依赖版本、接口字段、测试结果或已执行结论 | 文件、类名、方法签名、行号、调用链、依赖版本、数据库结构、测试结果或已执行结论 | 文件、类名、函数签名、行号、调用链、依赖版本、接口字段、测试结果或已执行结论 |
