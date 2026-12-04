# 价有据 PricePilot

T032 新品定价工作台。输入产品名即可获得一个有公开报价依据的建议试卖价，再根据本店的实收、销量和成本复盘。

## 安卓手机试用

用安卓手机打开 [GitHub 发布页](https://github.com/xuyame1978-create/PricePilot/releases/latest)，下载文件名以 `-android.apk` 结尾的安装包，点开安装，然后从主屏幕或应用列表打开「价有据 PricePilot」。如系统询问安装来源，仅为此次使用的浏览器或文件管理器授权。支持 Android 9 及以上，系统 WebView 或 Chrome 需为 97 或更高版本。

输入产品名称和可选规格，点「推荐一个试卖价」。联网可查公开报价、查看出处和使用已配置的模型。也可粘贴自己的报价原文，通过手机规则离线计算。底部「商品」「试卖记录」可查看已采用的价格、记录实际成交、从系统文件选择器导入收银 CSV。账本保存在应用私有目录，覆盖安装同签名新版即可继续。手机和电脑各自保存数据，卸载会清除手机账本。

安卓端可在「模型接入」配置自己的 OpenAI API Key。勾选记住密钥后使用 Android Keystore 加密保存。Ollama 选项连接手机自身的 127.0.0.1:11434，需要手机上已有可用的 Ollama 服务。自动查价可以独立使用。

## Windows 本机试用

### 桌面应用

从 [GitHub Releases](https://github.com/xuyame1978-create/PricePilot/releases/latest) 下载名称以 `windows-x64-setup.exe` 结尾的安装包，双击安装到当前 Windows 用户，再从桌面打开「PricePilot 价有据」。安装包内含 Node.js。使用 64 位 Windows 10/11、.NET Framework 4.8 和 Microsoft Edge WebView2 运行时。

同一用户覆盖安装后会继续使用安装目录中的 `private/workbench`。从源码版首次切换到安装版时，如需沿用已有账本，请先退出源码版并停止其本机服务，将原来的 `private/workbench` 复制到新安装目录（默认 `%LOCALAPPDATA%\Programs\PricePilot`）后再启动。

双击桌面的 **PricePilot 价有据** 即可进入独立窗口。桌面版自动连接或启动本机定价服务，和浏览器入口共用同一份商品、试卖计划及收银记录。再次双击快捷方式会唤回已有窗口。

在另一台 64 位 Windows 电脑上使用时，保留仓库目录结构，准备 Node.js 14.18 或以上、.NET Framework 4.8 和 Microsoft Edge WebView2 运行时。在仓库根目录运行以下命令，生成桌面程序和当前用户的快捷方式。首次构建会从 NuGet 下载并校验 WebView2 SDK，日常启动可离线使用。

```powershell
powershell.exe -NoProfile -File .\desktop\install.ps1
```

程序位于 `build/desktop/PricePilot.exe`。移动仓库后，关闭桌面应用并重新运行安装脚本，更新快捷方式。关闭窗口会结束本次由桌面程序启动的服务；启动前已在运行的服务继续供浏览器使用。

### 浏览器入口

环境为 Windows、Node.js 14.18 或以上，以及新版 Edge 或 Chrome。双击仓库根目录的 **启动 PricePilot.cmd**，浏览器会打开 [本机定价工作台](http://127.0.0.1:8320/)。本版仅使用 Node.js 内置模块，无需安装 npm 依赖或配置模型密钥。

也可在仓库目录打开 PowerShell，运行以下命令。试用期间保留服务窗口，按 Ctrl+C 结束该次启动的服务。

```powershell
node server.js --open
```

## 为自己的产品定价

1. 在「你卖的是什么产品？」下填写产品名称，按回车或点「推荐一个试卖价」。单份规格可填写容量或重量，也可直接写进品名，例如「柠檬茶 700毫升」或「沟帮子烧鸡 500克」。700 mL、700毫升、0.7升属于同一容量，500g、0.5公斤、1斤属于同一重量。单独填写纯数字时默认按克计算。工作台优先核对同规格单份零售价，也可按原文明确的每升、每100毫升或每斤等单价换算。首次没有匹配时会换用等价单位补查。结果保留来源链接、检索时间与可得的发布日期。自动查价无需配置模型或搜索密钥。也可展开「使用我自己的报价资料」粘贴原文。
2. 工作台按产品和计价单位筛选报价。启用模型后，它会阅读产品名和公开报价摘录，选择可比原句、要求确认，或决定再查一次门店菜单或品牌商店。结果页显示使用的模型与执行动作。未启用模型或调用失败时，页面注明规则来源与可用的故障信息。手动提供的同款同口径多档报价按不同价位取中间档，偶数取较低一档。按单位容量或重量报价时，可补填本店单份的毫升数或克数。
3. 结果页直接显示一个试卖价。点击「采用这个价格」即可保存，报价原文和成本核算按需展开。规格不确定时先核对该条原文；没有可靠报价时补充品名或资料。采用后可在商品详情点「记录实际成交」，填写成交价、销量和优惠，或导入本店人民币收银 CSV。完整且条件相近的试卖时段可记录报损并比较平均贡献。
4. 从「商品」进入已保存的定价，可删除或恢复商品和计划。旧商品点「获取推荐价」会按商品名自动查价。采用后，建议保存到原商品，原有记录和折叠的历史双价试算仍可查看。账本位于 `private/workbench/workspace.json`。
5. 右上角「经营设置」可随时修改经营阶段和渠道。「模型接入」可配置本机 Ollama 或 OpenAI。手动分析资料时，未配置模型可选择本机规则。自动查价使用网页索引，索引中的价格可能滞后；没有可靠报价时可改查更具体的品名。网络故障或服务限流时可以重试。

### 模型连接

选择 Ollama 可读取本机模型。选择 OpenAI 后粘贴官方项目的 API Key，软件通过 Windows 系统网络设置获取该账号可见的 GPT 等文本模型。也可以手动填写模型 ID，适用于密钥只有推理权限的情况。点击「测试并启用」会向 Responses API 发送一个简短请求并检查返回的 JSON。窗口会显示连接进度、认证、权限、额度或网络错误。仅在验证成功后切换模型。

OpenAI 密钥默认仅在服务内存中使用，也可设置环境变量 `OPENAI_API_KEY`。在 Windows 勾选「在这台电脑记住密钥」后，密钥由当前 Windows 用户的 DPAPI 加密保存到本机，下次打开可继续使用。模型根据原文核对报价，单价换算与贡献始终由程序执行。

### 数据口径

工作台保存报价、计价单位及出处。手记净销售额按折后单价乘件数计算，优惠另记；时段贡献另扣除已确认报损的变动成本。公开报价用于选取试卖价，销量以本店实际记录为准。

仓库的 [字段说明](docs/DATA_SCHEMA.md)、[数据源地图](docs/DATA_SOURCE_MAP.md) 和 [收银表头](data/samples/store_sales.csv) 供开发对接。仓库两份模拟 CSV 仅作开发测试，安装包不附带模拟素材。实际收银导入要求 `is_simulated=false`，旧版已有的模拟行不会展示或参与合计。

## 本地资料与发布

每个完成的版本都要在 GitHub Releases 提供对应版本的 Windows x64 安装包与 `SHA256SUMS.txt`。发布人员在装有 NSIS 3、Git、GitHub CLI 的 Windows 机器上操作，先提交并推送源码到主分支，再执行下面的步骤（将示例版本号、发布说明路径换成本次实际值）。

```powershell
.\desktop\package.ps1 -Version 0.1.0
# 试装 build\release\0.1.0 中的 setup.exe，检查快捷方式、定价工作台和本机服务。
.\desktop\publish.ps1 -Version 0.1.0 -NotesFile C:\Temp\PricePilot-release-notes.md
```

可用 `-MakeNsis` 指定 `makensis.exe` 的路径。发布脚本核对远程提交和安装包摘要，上传草稿附件并下载回验，再公开该版本和标签。依赖或网络失败时，先核对草稿状态，保留相同提交与已验收的安装包后继续。

安卓与 Windows 联合发版时，在 Windows 配置 JDK 17（`JAVA_HOME`）和 Android SDK（`ANDROID_HOME`），安装 `platforms;android-35` 与 `build-tools;35.0.0`。运行下列命令，将两个安装包和校验文件发布到同一版本。

```powershell
.\android\package.ps1 -Version 0.6.0
.\desktop\package.ps1 -Version 0.6.0
.\desktop\publish.ps1 -Version 0.6.0 -IncludeAndroid -NotesFile C:\Temp\PricePilot-release-notes.md
```

签名文件存于发布机器的 `%LOCALAPPDATA%\PricePilot-Signing`，由当前 Windows 用户保护密码。仅创建项目首个签名身份时使用 `-InitializeSigningKey`。后续更新复用原证书。发布团队应在安全位置备份 PKCS12 和可恢复的密码，DPAPI 文件绑定原 Windows 用户环境。签名材料不随源码和安装包分发。

真实订单、收银明细、采购表和授权文件存入本地 `private/`。开发密钥通过本地环境配置。Git 忽略规则已覆盖这些约定位置。

合入团队仓库前，确认仓库归属、可见性和第三方材料许可。正式发布应用时补充版本号和许可证选择。如发布安装包，在 GitHub Release 同时提供文件和 SHA256 校验值。
