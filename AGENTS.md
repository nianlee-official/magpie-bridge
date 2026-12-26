# Magpie Bridge 开发指引

本仓库根目录就是 Kettu 插件目录。使用原生 JavaScript、HTML 和 CSS，直接加载 `plugin.json` 所在目录即可运行。

## 修改入口

- `plugin.json` 声明设置、权限、额度来源、视图和挂载位置。变更设置键时要兼容已保存的配置。
- `sh.kettu/main.js` 在 Kettu 脚本沙箱内运行。网关请求集中在 `request()`，通过 `network.fetch` 访问用户配置的 Magpie 网关。密钥通过 `settings.secret` 读取，只用于请求头。
- `sh.kettu/ui/` 提供自定义看板。页面通过 `kettu.postMessage` 和 `kettu.onMessage` 与脚本交换数据。调整消息字段时同步检查 `ui.message` 处理器和页面渲染代码。
- 用户可见的配置或行为变更应同步更新 `README.md` 和 `README.zh-CN.md`。市场文案和截图在 `.kettu/`，截图用模拟账号和用量。

## 额度与用量

- 匹配原生订阅时使用服务商和邮箱。过期或缺少读取时间的记录应单独显示。
- Codex Plus 账号池按有效账号去重。至少两个账号同时具备 5 小时和 7 天读数时，分别计算各窗口已用百分比的等权平均值。仅当同一窗口的所有成员重置时间一致时才显示汇总重置时间。
- 统计周期只影响用量数据。切换「剩余」和「已用」时，进度条长度与百分比应一致，告警状态始终按已用比例判断。

## 验证

从仓库根目录执行以下检查。

```sh
node --check sh.kettu/main.js
node --check sh.kettu/ui/dashboard.js
node -e "for (const file of ['plugin.json', '.kettu/listing.json']) JSON.parse(require('node:fs').readFileSync(file, 'utf8'))"
```

按改动范围在 Kettu 中重载插件，验证今日用量卡、侧边栏看板、简版页面和状态栏。涉及网关时，覆盖空账号、鉴权失败和断连。涉及看板时，检查深浅色主题、窄屏布局和账号池置顶。

发布前用 Kettu 市场预检核对文件、权限和版本。安装包应在根层包含 `plugin.json`、`LICENSE` 和 `.kettu/`。将历史安装包和临时预览文件放在插件目录外。
