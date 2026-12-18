# MarketQ

市场指标监控网页。第一个页面：**A股股指估值监控**，跟踪主要指数的 PE、PB 与历史分位数。

- 数据源：NeoData 股票数据库 / 估值查询（通过 WorkBuddy MCP 连接器）
- 历史区间：2005-01 至今，6 大指数共 23,980 条日频记录、5,333 个交易日文件夹
- 技术栈：原生 HTML/CSS/JS + ECharts 5.5.1（已本地化，无外部依赖）
- 打开方式：`python scripts/serve.py` → http://127.0.0.1:8000/

## 数据存储

**历史上每个交易日一个文件夹，文件夹下只有一个 `IndexValuation.txt`，只存当日数据**（`data/YYYY/M/D/`，月/日不带前导零）。`|` 分隔，首行表头，之后一行一个指数：

```
data/2026/12/7/IndexValuation.txt
SECU_CODE|DT|PE_TTM|PE_LYR|PB_LF|PB_MRQ|PE_PERCENTILE_5Y|PB_PERCENTILE_5Y|DIVIDEND_YIELD_TTM|RISK_PREMIUM|PE_TTM_EX_NEG|PB_LF_EX_NEG|CONSTITUENT_COUNT|LOSS_CONSTITUENT_COUNT|TOTAL_MARKET_CAP|FLOAT_MARKET_CAP
000001.SH|20261207|15.93|16.76|1.39|1.39|77.15|67.08|2.37|4.73|13.84|1.39|2240|615|75621230631375|56290497438738.66
000300.SH|20261207|13.53|13.92|1.33|1.33|74.09|33.83|2.84|5.84|12.72|1.33|300|25|64468970624868.1|48318096200913.38
000688.SH|20261207|98.72|204.7|6.6|6.65|66.91|86.47|0.28|-0.54|65.92|6.6|50|13|6031244283930.22|4205648451606.47
...
```

- `DT` 为 `YYYYMMDD` 且与该文件夹日期一致；`SECU_CODE` 为带市场后缀的代码；空单元格表示无数据；数值保留原始精度。
- 更新数据 = 新增一个日期文件夹（或重跑取数脚本自动补新增日期），**不需要重建任何打包文件、没有数据副本**。
- `data/dates.txt` 是纯目录索引（每行一个 `YYYY/M/D`），供静态托管时按序读取；`data/meta.json` 存取数元信息与实时估值快照。两者都不含估值明细。

## 目录

```
index.html                    第一页
assets/app.js                 数据加载、| 文本解析、图表与交互
assets/style.css              深色科技风样式
assets/vendor/echarts.min.js  本地 ECharts
config/dataset.json           txt 表头/列名/内部键名/加载路径配置
config/indices.json           指数池、时间跨度、配色
config/market_events.json     A股历轮行情高低点静态列表
data/YYYY/M/D/IndexValuation.txt   每日估值（唯一明细数据源）
data/dates.txt                日期目录索引
data/meta.json                取数元信息与实时快照
scripts/fetch_valuation.py    从 NeoData 拉数并按交易日写 txt（增量）
scripts/dataset_io.py         表头/字段/行格式与每日文件读写
scripts/serve.py              本地服务 + 每日文件聚合读取
```

## 网页读取

页面不再读任何打包/打包副本文件，启动时读取 4 个配置，再加载每日 txt：

1. **推荐**：`python scripts/serve.py` 提供 `/api/index-valuations`，服务端实时扫描 `data/` 目录树，返回一个「表头 + 全部每日数据行」的文本，页面一次请求即可。新增日期文件夹后刷新页面即可见，无需任何构建步骤。
2. **纯静态托管**（如 `python -m http.server`、GitHub Pages）：无聚合接口时，页面读 `data/dates.txt`，并发 fetch 每个 `data/YYYY/M/D/IndexValuation.txt` 后合并成同样的文本。

两条路径共用 `parseDataset()`：按 `|` 拆列、按 `SECU_CODE` 分组组装各指数日频序列，图表逻辑不感知存储方式。因为按日切分后 `file://` 下浏览器既不能列目录也不能 fetch 本地文件，**双击 `index.html` 不再可用**，需要用 `serve.py` 或任意静态服务器打开（页面会给出提示）。

## 刷新数据

```bash
export CODEBUDDY_MCP_CONFIG=...   # WorkBuddy 会话环境变量，脚本从中读取连接器地址与凭据
python scripts/fetch_valuation.py           # 增量：补新增交易日 + 补新指数缺失的历史行
python scripts/fetch_valuation.py --codes 000688.SH --end 20261216   # 只补指定指数、指定截止日
python scripts/fetch_valuation.py --force   # 原地刷新所拉代码的行（不影响其他指数行）
python scripts/serve.py                     # 启动后打开 http://127.0.0.1:8000/
```

指数池以 `config/indices.json` 为唯一来源（脚本与页面都读它，最多 10 个代码/次）。新增一个指数时：在 `config/indices.json` 末尾加一条，再跑一次取数脚本，它的历史行会按日合并进已有的每日 txt，**原有行完全不动、不产生任何打包文件或副本**；`--codes` 可只补这个新指数。

`fetch_valuation.py` 按 2 年一段、每段一次调用（多指数合并查询），规避单次 500 条上限；凭据只从环境变量读取，不写入仓库。也可以手工把某个新交易日的 `IndexValuation.txt` 放进对应文件夹，再在 `data/dates.txt` 末尾追加该目录即可（`serve.py` 甚至不需要改索引）。

## 数据口径

- 指数 PE 按全部成分股整体法计算（含亏损成分股）；`PE_TTM_EX_NEG` 为剔除负值口径。
- `PE_PERCENTILE_5Y` / `PB_PERCENTILE_5Y` 为 NeoData 滚动 5 年窗口百分位，2005–2010 年间窗口可能不足 5 年。
- 近10年估值水位（`valuation_level_10y`，存于 `data/meta.json`）为最新值快照，不随查询日期变化，仅作当前水位参考。
- 各指数数据起点不同：上证 2005-01-04、沪深300 2005-04-08、中证500 2007-01-15、创业板指 2010-06-01、中证1000 2014-10-17、科创50（000688.SH，上证科创板50成份指数）2020-07-23（指数发布日，1,554 条）；起点前的日期文件夹里没有该指数的行。
- 重要日期点位为上证指数当日盘中最高/最低价（非收盘价），经逐日行情校验；牛熊划分为市场共识口径，存在分歧。

## 免责声明

以上内容基于公开数据和量化分析，仅供参考，不构成投资建议。市场有风险，投资需谨慎。任何投资决策应结合个人风险承受能力、资金状况和投资目标独立判断，必要时咨询持牌专业机构。过往表现不预示未来收益。
