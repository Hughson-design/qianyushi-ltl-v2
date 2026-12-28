# QIANYUSHI LTL V2

Shenzhen Qianyushi Supply Chain Service Co., Ltd. 的轻量化美国 LTL 询价、报价保存、BOL、Pickup、客户账户与押金管理平台。

> 当前版本定位为可运行的 V2 MVP。范围刻意保持精简：不包含 Label、Tracking、POD、Invoice 或 Rebill。

## 已实现功能

- 中英文界面切换。
- 用户登录、退出、管理员初始化。
- 客户公司、登录用户、角色、启用状态与初始化密码管理。
- 客户独立报价、地址簿和押金数据隔离。
- 每个客户可配置加价百分比、最低加价和是否允许自行生成 BOL。
- Smart Quote：从多行中英文文本识别发货地、收货地、商业/住宅、尾门、预约、包装、尺寸和重量。
- 自动把厘米转换为英寸、千克转换为磅，并四舍五入。
- Freight Details 固定使用 inch / lb。
- 多货物行、包装类型、可堆叠、托数、尺寸、单托重量、自动总重量、自动密度 Class、危险品标记、英文品名与货值。
- 美国 ZIP Code 自动匹配州和城市；多城市 ZIP Code 可下拉选择。
- WWEX/SpeedShip、Priority1 与 TQL 实时询价适配。
- 每个渠道分别取最低五个报价，再统一排序。
- 客户销售价按 `max(成本价 × (1 + 加价率), 成本价 + 最低加价)` 计算。
- 保存 Quote 和完整 Sender/Receiver 下单资料。
- 在下单资料或 Quotes 页面生成 BOL。
- Generate BOL 同时向承运商预约 Pickup，并从客户押金扣款。
- Void Shipment 同时取消承运商运单/Pickup，并在成功后退回押金。
- WWEX BOL 文件下载。
- Priority1 按 Reference 查重和异常响应恢复，防止重复创建运单。
- TQL 报价、Tender、BOL 邮件发送与重复 Tender 恢复；密钥到位并获准测试后启用。
- Orders、Quotes、Address Book、Deposit、Customers、Settings 和 Help 页面。

## 报价界面更新（2026-11-14）

- 询价结果按现有排序显示前 5 条，统一使用单列列表。每条报价左侧用 P（Priority1）、T（TQL）或 W（WWEX）标明报价平台。
- 报价金额左侧显示预计运输天数（Transit days），手机端也可查看。承运商未返回时效时显示「未提供」。
- 首次打开询价页面时，READY DATE (PT) 默认填入美国太平洋时间的当天，自动适用冬令时和夏令时，可手动修改。询价及下单表单均标注时区。
- 双击报价行可打开该报价的下单表单。也可单击选择报价，再点「继续填写下单资料」。打开表单后仍需手动提交。

## 技术栈

资料识别页面更新（2026-11-19）：新增 `/shipment-reader`，支持粘贴文字/截图和上传图片、PDF、Excel、Word、TXT/CSV，先生成可编辑草稿及核对提醒，再手动带入询价。AI 文件识别需配置服务器 `OPENAI_API_KEY`，未配置时普通文字解析仍可使用；不会自动询价或创建运单。参见 [使用与配置说明](docs/SHIPMENT-READER.md)。

- Next.js 16 App Router
- React 19
- TypeScript
- Supabase Postgres、Auth 与 REST/RPC
- Priority1 LTL API
- WWEX/SpeedShip API
- TQL LTL API
- pnpm

## 项目结构

```text
.
├─ public/                     Logo 等公开静态文件
├─ src/
│  ├─ app/
│  │  ├─ api/                  登录、客户、地址、报价、BOL、押金等服务端接口
│  │  ├─ globals.css           全局页面样式
│  │  ├─ layout.tsx            页面元数据和根布局
│  │  └─ page.tsx              当前单页工作台界面
│  ├─ data/                    ZIP Code 与城市数据
│  └─ lib/
│     ├─ carriers/             Priority1、WWEX 和 TQL 适配器
│     ├─ auth-server.ts        登录会话和角色权限
│     ├─ smart-quote-parser.ts Smart Quote 解析器
│     └─ supabase-server.ts    Supabase 服务端访问封装
├─ outputs/                    Supabase SQL 与历史产品需求基线
├─ docs/                       详细规格、部署和 GitHub 指南
├─ .env.example                环境变量模板，不含真实密钥
└─ package.json
```

`API/` 是本机参考资料目录，可能包含接口凭据，已加入 `.gitignore`，不会包含在 GitHub 安全包中。

## 本地运行

要求：Node.js 20 或更高版本，推荐使用 pnpm。

```powershell
pnpm install
Copy-Item .env.example .env.local
pnpm dev
```

在 `.env.local` 中填入 Supabase 和需要启用的承运商配置，然后打开：

```text
http://localhost:3000
```

## 检查与正式运行

```powershell
pnpm typecheck
pnpm build
pnpm start
```

## 数据库安装

在新的 Supabase 项目中，按以下顺序在 SQL Editor 执行：

1. `outputs/supabase-create-saved-quotes.sql`
2. `outputs/supabase-enable-address-book.sql`
3. `outputs/supabase-enable-bol-and-deposit.sql`
4. `outputs/supabase-fix-bol-retry.sql`
5. `outputs/supabase-enable-login-and-customers.sql`
6. `outputs/supabase-enable-settings.sql`
7. `outputs/supabase-complete-sidebar-features.sql`
8. `outputs/supabase-correct-qianyushi-name.sql`
9. `outputs/supabase-enable-tql.sql`
10. `outputs/supabase-enable-address-categories.sql`
11. `outputs/supabase-enable-dual-address-category.sql`
12. `outputs/supabase-enable-single-session.sql`
13. `outputs/supabase-enable-customer-admin.sql`
14. `outputs/supabase-enable-login-email-change.sql`
15. `outputs/supabase-enable-quote-input-history.sql`
16. `outputs/supabase-add-quote-input-username.sql`
17. `outputs/supabase-enable-mothership-settings.sql`
18. `outputs/supabase-fix-booking-attempt-ledger.sql`
19. `outputs/supabase-security-hardening.sql`
20. `outputs/supabase-enable-ai-budget.sql`
21. `outputs/supabase-enable-booking-release-audit.sql`

这些脚本使用 `IF NOT EXISTS` 或兼容性修改为主，但生产环境执行前仍应备份数据库。完整说明见 [Supabase 部署说明](docs/SUPABASE-SETUP.md)。

## 首次管理员

数据库 SQL 完成且 `app_users` 为空时，首页会显示首次管理员创建界面。创建后即可登录。总管理员可以管理客户、用户、押金、平台设置，并切换当前操作客户。

## 环境变量

| 变量 | 作用 | 是否可公开 |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase 项目 URL | 可以 |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase Auth publishable key | 可以 |
| `SUPABASE_SECRET_KEY` | 服务端数据库管理密钥 | 绝对不可以 |
| `PRIORITY1_API_BASE` | Priority1 沙盒 API 根地址 | 建议保密 |
| `PRIORITY1_API_KEY` | Priority1 API 密钥 | 绝对不可以 |
| `WWEX_AUTH_URL` | WWEX OAuth 地址 | 建议保密 |
| `WWEX_CLIENT_ID` | WWEX OAuth Client ID | 不可以 |
| `WWEX_CLIENT_SECRET` | WWEX OAuth Client Secret | 绝对不可以 |
| `WWEX_AUDIENCE` | WWEX OAuth audience | 建议保密 |
| `WWEX_API_BASE` | WWEX 沙盒 API 根地址 | 建议保密 |
| `TQL_AUTH_URL` | TQL OAuth 地址 | 建议保密 |
| `TQL_API_BASE` | TQL LTL API 根地址 | 建议保密 |
| `TQL_SUBSCRIPTION_KEY` | TQL API subscription key | 绝对不可以 |
| `TQL_CLIENT_ID` | TQL OAuth Client ID | 不可以 |
| `TQL_CLIENT_SECRET` | TQL OAuth Client Secret | 绝对不可以 |
| `TQL_USERNAME` | TQL TRAX 用户名 | 不可以 |
| `TQL_PASSWORD` | TQL TRAX 密码 | 绝对不可以 |
| `TQL_SCOPE` | TQL OAuth scopes（空格分隔） | 建议保密 |
| `TQL_BOL_EMAIL` | 接收 TQL BOL 的邮箱 | 不建议公开 |

## 安全原则

- 浏览器不直接获得 Supabase secret key 或承运商密钥。
- 所有数据库和承运商调用均由 Next.js Route Handlers 在服务器端完成。
- 登录令牌保存在 HttpOnly Cookie 中。
- 数据表启用 RLS，并撤销 anon/authenticated 的直接访问；应用服务器使用 secret key 访问。
- `.env.local`、`API/`、构建缓存和依赖目录禁止上传 GitHub。
- GitHub 仓库建议设为 Private。

## 当前验证结果

- TypeScript 检查通过。
- Next.js 正式构建通过。
- WWEX/ESTES 沙盒已成功返回 BOL 并安排 Pickup。
- Priority1/ABF 沙盒已成功返回 BOL `60016048142` 与 Pickup `WWW0000000`。
- Priority1 Reference 查重确认同一 Reference 只有一票运单。
- TQL 生产认证和报价已验证；真实 Tender、取消及资金核对仍需单独批准的验收，不等同于已完成真实出单测试。
- R&L 沙盒曾出现承运商在服务器端创建运单、但响应字段异常的情况；当前版本已在重试前查询 Reference，并可在只有一条且 BOL/Pickup 齐全时恢复该结果。

## 详细文档

- [产品与开发规格](docs/PRODUCT-AND-DEVELOPMENT-SPEC.md)
- [Supabase 部署说明](docs/SUPABASE-SETUP.md)
- [GitHub 上传与部署指南](docs/GITHUB-UPLOAD-GUIDE.md)
- [测试与验收清单](docs/TEST-AND-ACCEPTANCE.md)

## 明确不在当前版本范围内

- Shipping Label
- Tracking
- POD
- Invoice
- Rebill/Adjustment 工作流
- 生产承运商账号切换
- 危险品 BOL 的完整 UN Number、Proper Shipping Name、Packing Group 等申报

生产上线前必须换成生产 API 地址与密钥，并使用小额、可撤销测试单逐家承运商验收。

TQL 当前没有提供取消 API。TQL 运单必须先联系 TQL 人工取消，系统不会在承运商取消前自动退款。

安全状态机、待核对运单操作及数据库验证见 [安全修复说明](docs/SECURITY-HARDENING.md)。

资料识别使用 GPT-6 Luna；每日保护额度、超额暂停及提示见 [资料识别说明](docs/SHIPMENT-READER.md)。

## 2026-11-20 界面优化

- 报价页采用紧凑工作台布局：缩小标题和表单间距，货物字段在中等屏幕分两行排列，保留尺寸完整显示；报价结果采用紧凑间隔色列表。
- 资料识别页压缩上传区和空白预览，增加用量条，将额度说明折叠；额度不足提示继续直接显示，保留文件打开及货物编辑。
- 公司账户统一绿色导航和用户列表；客户工作区改为更小的多列卡片。
- 设置页移除 TQL 连接检查入口。此次仅调整界面，不改报价计算、客户权限、数据库结构或承运商调用流程。

## 客户押金总览（2026-11-20）

总管理员进入 Deposit 可按行查看所有客户的最近一次实际充值金额、充值时间（PT）及当前可用余额。最近充值仅统计正数 DEPOSIT，排除取消退款、预留释放及余额修正。无充值与未开户分别标识，不以零余额代替缺失账户。

点击客户行打开其充值、出单扣款/预留、预留释放及取消退款流水，显示变动金额、变动后余额、报价单及说明，支持搜索客户和每页50条翻页。查看明细不会切换工作区。总管理员可在客户明细窗口展开“充值／调整押金”，明确显示目标客户；正数充值、负数扣减，必填付款凭证或原因，提交后刷新总览与明细。页面下方不再重复显示工作区充值调整区域。总览及跨客户明细接口仅限总管理员；客户管理员和普通用户仍只看自己公司的押金。无需数据库迁移。

## 客户加价统一设置（2026-11-20）

Settings 已移除 Customer pricing；接口不再返回或保存平台默认加价。加价百分比和最低加价统一由总管理员在 Company Account → 客户工作区 → 编辑中设置。询价只读取当前客户的有效加价，0% 是明确的零加价；客户资料缺失、停用、加价无效或读取失败时暂停询价，在调用任何承运商前返回明确提示，不回退为平台加价或零加价。历史数据库字段保留但不再使用，无需数据库迁移。验证包含普通及流式询价、设置接口及零加价情况，使用模拟承运商，不发送真实询价。

## 导航名称调整（2026-11-20）

Company Account 位于侧边栏 Settings（设置）分组下；原 Settings 入口、页面标题及面包屑改名为 Profile（资料设置），保存按钮改为 Save profile。原有管理员权限、资料和报价渠道设置功能保持不变。


## 页面命名统一（2026-11-20）

侧边栏业务组统一为 Shipping（运输业务）：New Quote（新建报价）、Saved Quotes（已保存报价）、Shipments（运单）、Smart Import（智能识别）和 Address Book（地址簿）。Settings（设置）保留；总管理员的公司入口为 Customers & Users（客户与用户），押金入口为 Deposits（押金管理）；客户管理员保留 Company Account（公司账户），客户用户查看 Account Balance（押金余额）。My Account（我的账户）保留，原 Profile 改为 Platform Settings（平台设置）。客户工作区标题改为 Customers（客户列表），Quote input 改为 Quote Input History（询价原文记录）。菜单、页面标题和中英文面包屑统一；路由、数据、权限和业务行为不变。


### 报价与运单列表排序（2026-11-20）

已保存报价、运单列表支持点击数据列表头排序，再次点击切换升序／降序；箭头表示当前方向。支持报价号／BOL、Reference / PO、路线、客户、承运商、发货日期、状态和价格。价格按数值、日期按日期先后、编号按自然顺序排列，空值始终在末尾。两个页面分别保留本次访问的排序选择，搜索后继续应用排序；默认仍为原有的新记录优先。排序适用于当前加载的记录（现有接口最多返回最近100条），不改变数据或权限，无需数据库变更。


### 运单邮编列（2026-11-20）

运单列表的路线拆分为发货邮编（Origin ZIP）、收货邮编（Destination ZIP）两列，各自支持升序／降序排序，邮编保留前导零；已保存报价继续显示合并路线。无需修改数据库。


### 平台帮助重写（2026-11-20）

右上角帮助按当前中英文菜单重写为13个可展开章节：快速开始、智能报价示例、智能识别与补全、货物和服务、收货地址验证、比价、保存与出单、列表搜索排序、取消与异常核对、地址簿、账户权限、押金以及iPhone快速询价。明确Mothership仅比价、TQL取消需联系承运商、下单状态不明时先核对，以及收货地址验证的跳过规则。仅更新说明与展示，不改变业务和权限，无需数据库变更。


### 仓库打托实测资料（2026-11-23）

单票Excel中，长列内以多行‘长×宽×高, N lbs’填写且宽、高列为空时，支持每行识别为1托。未标尺寸单位的此类美国仓库lb明细按英寸推断并提示核对；明写cm的行保留厘米。逐托实测重量优先于旧汇总重量，差异列入提示，不平均分配旧总重；原总件数不作托数或每托件数。格式不完整、多单号或多条有单号的记录不进行该自动覆盖。原有分列cm/kg且总重一致的识别规则保留。无需数据库变更。


### 查询记录与查询来源（2026-11-24）

询价原文记录改名为查询记录（Query History），菜单、标题、面包屑和帮助同步。每条记录显示数据库已有的source：mobile为手机快速询价页面（/quick-quote），desktop为电脑端主页面。区分页面入口而非物理设备，旧记录可直接显示；未知值显示来源未知。无需SQL变更，权限范围、原文和时间记录保持不变。


### 新建客户重复提示（2026-11-26）

新建客户前，先核对客户代码及可选首位用户邮箱是否已被使用。重复时返回409及明确提示，不创建客户、押金账户或登录用户；唯一约束的并发冲突也转为安全提示，不暴露数据库细节。仅在核对成功后继续原有创建流程，无需数据库变更。


### Priority1 Limited access 修复（2026-11-27）

补上 Limited access → LTDDEL（Limited Access Delivery）的询价映射，保留尾门、住宅和预约等原有服务。不手工添加固定附加费，价格使用Priority1返回的总额。官方参考：https://api.priority1.com/about 。V2 dispatch按quoteId使用已定价的报价；旧的Limited access草稿缺少已正确询价的标记时，要求重新询价并在押金预留前阻止出单。已有待核对运单仍允许只核对、不重复下单。73项本地测试通过；经用户批准，2026-11-27仅调用Priority1正式询价接口对照91710→76132、2026-11-30、1托、57×40×88英寸、1188lb、Class 92.5（可堆叠，通用品名），两组均含尾门派送和预约：Roadrunner由$496.40升至$546.40（+$50.00），Custom Companies由$479.19升至$549.74（+$70.55），与提供的Priority1截图一致。仅2次询价，未调用其他平台、未出单或调整押金。无需SQL。


### 附加服务完整性修复（2026-11-27）

询价按平台先检查服务能否完整表达：TQL/WWEX不再把“住宅派送＋Limited access”静默降级为住宅；TQL拒绝两端住宅。只跳过不支持的平台，其余平台继续返回报价；电脑和手机页面均显示明确原因，全部无报价时也显示原因。旧的此类草稿在新出单预留押金前被阻止，已有待核对运单仍可核对。

Mothership新增delivery.limitedAccess。住宅未明确请求电话预约时发送residential＋scheduledDelivery，仅保留Mothership自营报价；明确勾选Appointment delivery时保留电话appointment，不混发scheduledDelivery，并排除需要数字预约的自营住宅报价，保留兼容的其他承运商报价。住宅提货不自动添加派送预约。Mothership仍仅比价，不支持本平台出单。

Overlength freight在四个平台均暂停自动报价并提示人工核实，不再将勾选项静默忽略。虽然Priority1公开ELS_6至ELS_30等代码，但尚未确认长度区间及承运商计费规则，不凭代码名称推断，也不手工加固定费用。确认规则后再实现。未勾选超长时仍按原逻辑传递真实尺寸，此修复不保证所有尺寸条件的超长费均已核实。

参考：Priority1 https://api.priority1.com/about；Mothership https://docs.mothership.com/reference/accessorials 及 https://docs.mothership.com/reference/createquote；TQL和WWEX使用其提供的接口说明与Postman样例。无需SQL。80项离线测试及完整构建通过；本次未向任何承运商发送真实询价或出单。


### TQL 单平台诊断（2026-11-28）

总管理员可通过 ?rateProvider=tql 使用同一询价表单，仅向TQL询价；服务端验证管理员和同源请求，在调用任何承运商前排除其他渠道，不改变已保存的平台设置。普通询价保持原行为。诊断显示认证响应格式或询价HTTP状态，不展示凭据或承运商响应值；仍遵循当前客户加价与服务检查。83项离线测试通过，包含JSON/流式隔离、非管理员拒绝及TQL停用时不调用其他渠道。


### 手机询价日期与TQL校验提示（2026-11-28）

手机快速询价页增加可见、可修改的发货日期（Pacific Time），与询价请求使用同一个readyDate状态，修改日期清空旧结果。保留当天默认日期，不暗中替用户修改提货日。TQL返回HTTP 400时，普通询价按界面语言显示简短的一句核对提示，不泄露承运商原始响应。仅TQL复现中，2026-11-28的手机请求在约0.4秒返回400；同票2026-11-30电脑请求成功，同一手机页面仅改为2026-11-30后，TQL在约8.9秒返回5个报价，最低客户价$226.83，与电脑一致；两次对照仅调用TQL，未出单或操作押金。此提示不将所有400一概判定为日期错误。84项离线测试及完整构建通过，无需SQL。


### 询价默认内容清空（2026-11-28）

电脑及手机Smart Quote默认文字为空，仅保留简短操作提示。Route起运/目的地ZIP及地址不再预填示例。Freight Details初始行及新增行的包装、托数、件数、长宽高、重量、品名、货值默认留空，空货物不显示计算Class。保留字段、单位提示、智能识别、自动填充、进位换算、手动输入及报价流程；原有日期规则保留。无需SQL。


### TQL 明确错误分类（2026-11-28）

周六、周日的TQL提货日期在询价前拦截并明确提示非工作日，不请求认证或报价；不以日历推断法定节假日。其他日期、地址、货物问题仅根据承运商明确校验信息归类，多项错误单独提示；无法识别原因的HTTP 400显示“询价失败（HTTP 400），原因未明确。”，不猜测原因或回显原始响应。中英文按当前界面语言各显示一句，电脑及手机共用。88项离线测试及完整构建通过，本次未发送真实询价、未出单或操作押金，无需SQL。


### P1／TQL 独立对照（2026-12-05）

管理员隔离测试模式支持 ?rateProvider=priority1 或 ?rateProvider=tql，服务端只调用所选且已启用的平台，不改变平台开关，不调用其他承运商。保留管理员和同源检查。用于固定资料、仅改变某一服务条件的对照；不自动下单或操作押金。88项离线测试及完整构建通过。

### 出单地址拆分修复

询价和出单共用 us-location 解析，出单打开时从站内邮编库读取候选城市，保留用户填写的匹配城市，不按第一个逗号推断。街道不再进入 City，Building／Suite／Unit 保留到 Address 2；不增加 Google 或 AI 请求。资料改变会取消旧的待完成地址填充。必填项校验失败时显示字段与发／收货方提示，保留浏览器原生校验和服务端检查。93 项离线测试通过；无真实询价、出单或资金变更，无需 SQL。

### TQL BOL 多收件人

TQL_BOL_EMAIL 支持逗号、分号或换行分隔多个邮箱，按独立地址数组传入 customerEmailAddresses；默认配置优先，否则依次使用发货人或收货人邮箱。登录邮箱不自动作为文档收件人。地址格式在押金预留前检查；缺少 carrierPriceId 与缺少接收邮箱分别提示。95 项离线测试及构建通过。生产默认收件人需在 Vercel 保存 TQL_BOL_EMAIL 后重新部署生效；本次未真实出单或发送邮件。

### TQL 只读核查

管理员可通过 /api/quotes/[id]/tql-status 对比本站保存资料与 TQL GetQuote、Tracking 的实际返回。只访问对应报价和返回 PO 的追踪记录，不 tender、不重发邮件、不取消或改变资金。验证返回 quoteId／poNumber，白名单输出地址、货物、服务、状态及时间，不输出凭据或签名证明；不把配置邮箱或 Tendered 当作邮件送达证据。98 项离线测试及构建通过，无需 SQL。

### Priority1 只读核查

新增管理员 /api/quotes/[id]/priority1-status，按系统唯一 Reference 查询现有运单，输出 P1 HTTP 状态、运单标识及提示，区分 BOL／Pickup 缺失。仅调用 status，不 dispatch、不取消、不改变资金。100 项离线测试及构建通过，无需 SQL。

### Pending booking synchronization

Saved Quotes and Shipments check existing pending bookings when opened, then every 60 seconds while the page is visible. Returning to the page triggers a check (50-second cooldown). Closing the page stops polling; reopening resumes it. POST /api/quotes/sync scopes records to the signed-in workspace and checks up to five pending records per batch, rotating checks. No dispatch, tender, new reservation, refund, or cancellation occurs in this flow.

Priority1 BOL identifiers are saved separately from pickup confirmation, so pending shipments with a BOL appear in Shipments and retain document downloads. Only a unique matching system reference plus confirmed carrier status or pickup confirmation finalizes the existing booking. Unknown, canceled, ambiguous, and failed lookups keep reservations pending. TQL and WWEX use their existing reconcile-only lookups.

### TQL tender confirmation and audit

TenderShipment follows the supplied TQL documentation section 3.2: carrierPriceId and customerEmailAddresses are top-level fields, while commodities and locations are inherited from the selected quote. The request sample uses hoursClose; the field breakdown inconsistently calls it hoursClosed, so confirmation from TQL is still needed before changing that field.

New tender attempts save the exact body (without authorization headers or credentials) and a bounded response summary in provider_ref.tqlTenderAudit before accepting a booking. A PO alone is insufficient: successful responses must identify the expected quote, return statusCode 201 with an empty errors list, and have a matching operational pickup/delivery route in the tracking record (ZIP/state when present, or exact city/state in firstPick and lastDrop). Missing tracking data stays pending, and reconciliation never re-tenders. Existing historical records without an audit cannot prove the original request contents or email recipients.

Admin GET /api/quotes/:id/tql-status may include comparePo for a read-only tracking comparison. preparedRequest is built from current saved details/configuration and is explicitly not a historical transmission log.
