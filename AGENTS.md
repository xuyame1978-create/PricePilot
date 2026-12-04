# PricePilot 的版本交付

每做完一版可试用的软件，都要把该版 Windows x64 安装包发布到 `xuyame1978-create/PricePilot` 的 GitHub Releases。源码、版本标签、安装包、SHA-256 校验文件应对应同一个版本。

在干净的主分支上提交并推送该版源码，选取未用过的版本号，按 README 的发布步骤构建、试装和发布。交付前从 GitHub 下载发布附件，核对 SHA-256，并把安装包下载链接给用户。遇到发布失败时，继续处理或明确说明尚未发布。
