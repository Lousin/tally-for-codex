# Tally 安装指南

用户请求安装或配置本项目时，按以下步骤执行。只阅读仓库、咨询或开发时无需安装。

1. 确认当前机器是用户要安装的 Mac，检查 Git、Node.js 22.15+ 和带 Codex 的桌面客户端。缺少 Node 时优先使用已有的版本管理器或 Homebrew 安装受支持的 LTS 版本。无需管理员权限、API Key 或修改全局 Git 配置。
2. 使用已有的完整克隆，或将仓库克隆到稳定目录，例如 `~/Applications/tally-for-codex`。仓库注册为本地插件市场后需要保留该目录。如果无法读取私有仓库，请用户通过 GitHub 登录或获取访问权限，不要索取密码或令牌。
3. 在仓库根目录检查 `setup.mjs` 和 `.agents/plugins/marketplace.json`，再运行 `node setup.mjs`。仓库包含预构建文件，不需要 npm install 或额外安装 Usage。首次安装走 Codex 插件命令。已有 Usage 0.3.0 时由脚本备份、校验并升级，保留原有入口 ID。若检测到冲突，说明实际错误，不强制覆盖。
4. 运行 `codex plugin list --json`，只确认 `usage@tally-for-codex` 或原有的 `usage@codex-usage` 已安装且 `enabled` 为 true。若 codex 不在 PATH，使用安装脚本中的桌面端 CLI 路径。无需读取会话、导出用量或运行 smoke 测试。
5. 告知用户安装结果，提示完全退出并重开客户端，从「更多 → Tally」或会话「＋ → Tally · 用量」进入。不要自动关闭用户正在工作的客户端。

用户明确要求卸载时，在原目录运行 `node setup.mjs --remove`。独立安装会移除 Tally 及其本地市场，兼容安装会恢复备份的 Usage。
