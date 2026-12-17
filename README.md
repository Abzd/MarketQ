# MarketQ

市场指标监控网页。第一个页面：**A股股指估值监控**，跟踪主要指数的 PE、PB 与历史分位数。

- 数据源：NeoData 股票数据库 / 估值查询（通过 WorkBuddy MCP 连接器）
- 历史区间：2005-01 至今，五大指数共 22,426 条日频记录
- 技术栈：原生 HTML/CSS/JS + ECharts 5.5.1（已本地化，无外部依赖）
- 打开方式：直接双击 `index.html` 即可；HTTP 下也可直接读取 txt 数据源

## 数据存储

采用 `rs_data/YYYY/M/D/` 日期归档目录（月/日不带前导零），**本次使用的所有指数估值全部放在一个 `IndexValuation.txt` 中**，`|` 分隔，首行为表头：

```
rs_data/2026/12/17/IndexValuation.txt
SECU_CODE|DT|PE_TTM|PE_LYR|PB_LF|PB_MRQ|PE_PERCENTILE_5Y|PB_PERCENTILE_5Y|DIVIDEND_YIELD_TTM|RISK_PREMIUM|PE_TTM_EX_NEG|PB_LF_EX_NEG|CONSTITUENT_COUNT|LOSS_CONSTITUENT_COUNT|TOTAL_MARKET_CAP|FLOAT_MARKET_CAP
000001.SH|20050104|21.29|29.23|2.03|2.04|0.08|0.08|3.82||18.32|2.02|881|117|2856138013410.05|723966111974.48
```

- 一行 = 一个指数一个交易日；按 `DT` 升序、日内按指数池顺序排列，空单元格表示无数据。
- `DT` 为 `YYYYMMDD`，`SECU_CODE` 为带市场后缀的代码；数值保留原始精度，不做四舍五入。
- 日期目录 = 取数归档日（可用 `--as-of` 指定），每次刷新生成一份可回溯的数据快照。
- 同目录的 `IndexValuation.meta.json` 存取数元信息与实时估值快照；`IndexValuation.js` 是 `build_dataset.py` 从 txt 机械生成的字符串副本，仅用于绕过浏览器对 `file://` 下 fetch 的限制（不是第二份数据源）。

## 目录

```
index.html                       第一页
assets/app.js                    数据解析、图表与交互逻辑
assets/style.css                 深色科技风样式
assets/vendor/echarts.min.js     本地 ECharts
config/indices.json              指数池、时间跨度、配色
config/market_events.json        A股历轮行情高低点静态列表
rs_data/YYYY/M/D/
  IndexValuation.txt             唯一估值数据源（| 分隔）
  IndexValuation.meta.json       取数元信息与实时快照
  IndexValuation.js              file:// 加载适配（由脚本生成）
data/manifest.js                 配置 + 元信息 + 数据集路径描述（由脚本生成）
scripts/fetch_valuation.py       从 NeoData 拉数并写 txt
scripts/dataset_io.py            txt 表头/字段/行格式与读写
scripts/build_dataset.py         生成 manifest.js 与 file:// 适配
```

## 网页读取

`index.html` 引入 `data/manifest.js`，其中 `dataset` 描述归档目录、表头、列名与内部键名；`app.js` 按 `|` 解析文本并按 `SECU_CODE` 组装各指数序列：

- HTTP(S) 下 `fetch(base + '/IndexValuation.txt')` 直接读 txt；
- `file://`（双击打开）下自动加载 `IndexValuation.js` 包装，解析同一份文本；
- 两种路径都走同一套 `parseDataset()`，图表代码无需感知存储格式。

## 刷新数据

```bash
export CODEBUDDY_MCP_CONFIG=...   # WorkBuddy 会话环境变量，脚本从中读取连接器地址与凭据
python scripts/fetch_valuation.py --as-of 2026-12-17   # 拉取并写入对应日期目录
python scripts/build_dataset.py                        # 生成 manifest.js 与 wrapper
```

`fetch_valuation.py` 按 2 年一段、每段一次调用（5 个指数合并查询），规避单次 500 条上限；凭据只从环境变量读取，不写入仓库。日常只需重新生成加载适配时，单独运行 `build_dataset.py` 即可。

## 数据口径

- 指数 PE 按全部成分股整体法计算（含亏损成分股）；`PE_TTM_EX_NEG` 为剔除负值口径。
- `PE_PERCENTILE_5Y` / `PB_PERCENTILE_5Y` 为 NeoData 滚动 5 年窗口百分位，2005–2010 年间窗口可能不足 5 年。
- 近10年估值水位（`valuation_level_10y`，存于 meta）为最新值快照，不随查询日期变化，仅作当前水位参考。
- 各指数数据起点不同：上证 2005-01-04、沪深300 2005-04-08、中证500 2007-01-15、创业板指 2010-06-01、中证1000 2014-10-17。
- 重要日期点位为上证指数当日盘中最高/最低价（非收盘价），经逐日行情校验；牛熊划分为市场共识口径，存在分歧。

## 免责声明

以上内容基于公开数据和量化分析，仅供参考，不构成投资建议。市场有风险，投资需谨慎。任何投资决策应结合个人风险承受能力、资金状况和投资目标独立判断，必要时咨询持牌专业机构。过往表现不预示未来收益。
