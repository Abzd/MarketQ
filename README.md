# MarketQ

市场指标监控网页。第一个页面：**A股股指估值监控**，跟踪主要指数的 PE、PB 与历史分位数。

- 数据源：NeoData 股票数据库 / 估值查询（通过 WorkBuddy MCP 连接器）
- 历史区间：2005-01 至今，五大指数共 22,426 条日频记录
- 技术栈：原生 HTML/CSS/JS + ECharts 5.5.1（已本地化，无外部依赖）
- 打开方式：直接双击 `index.html` 即可（数据打包为 `data/bundle.js`，不依赖 fetch/本地服务器）

## 目录

```
index.html                  第一页
assets/app.js               图表与交互逻辑
assets/style.css             深色科技风样式
assets/vendor/echarts.min.js 本地 ECharts
config/indices.json          指数池、时间跨度、配色
config/market_events.json    A股历轮行情高低点静态列表
data/series/*.json           各指数原始日频序列
data/snapshot.json           实时快照与近10年估值水位
data/meta.json               取数元信息
data/bundle.js               页面使用的压缩数据（列式存储）
scripts/fetch_valuation.py   从 NeoData 拉取数据
scripts/build_bundle.py      生成 data/bundle.js
```

## 刷新数据

```bash
export CODEBUDDY_MCP_CONFIG=...   # WorkBuddy 会话环境变量，脚本从中读取连接器地址与凭据
python scripts/fetch_valuation.py
python scripts/build_bundle.py
```

`fetch_valuation.py` 按 2 年一段、每段一次调用（5 个指数合并查询），规避单次 500 条上限；凭据只从环境变量读取，不写入仓库。

## 数据口径

- 指数 PE 按全部成分股整体法计算（含亏损成分股）；`pe_ttm_ex_neg` 为剔除负值口径。
- `pe_percentile_5y` / `pb_percentile_5y` 为 NeoData 滚动 5 年窗口百分位，2005–2010 年间窗口可能不足 5 年。
- 近10年估值水位（`valuation_level_10y`）为最新值快照，不随查询日期变化，仅作当前水位参考。
- 各指数数据起点不同：上证 2005-01-04、沪深300 2005-04-08、中证500 2007-01-15、创业板指 2010-06-01、中证1000 2014-10-17。
- 重要日期点位为上证指数当日盘中最高/最低价（非收盘价），经逐日行情校验；牛熊划分为市场共识口径，存在分歧。

## 免责声明

以上内容基于公开数据和量化分析，仅供参考，不构成投资建议。市场有风险，投资需谨慎。任何投资决策应结合个人风险承受能力、资金状况和投资目标独立判断，必要时咨询持牌专业机构。过往表现不预示未来收益。
