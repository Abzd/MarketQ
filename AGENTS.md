# AGENTS.md — MarketQ 项目约定

本文件是 MarketQ 的强制性工程约定。**任何后续的数据新增、取数脚本改动、页面读取逻辑改动或重构，都必须遵守下面的日度数据存储规范**；若确需变更格式，须先由用户明确同意并同步更新本文件。

## 1. 日度数据存储规范（最高优先级）

**历史上每个交易日一个文件夹，文件夹下只放一个 txt 文件，且只存当日数据。** 这样以后更新数据只需新增一个日期文件夹。

```
data/YYYY/M/D/IndexValuation.txt
```

- `YYYY` 四位年，`M` / `D` 为**不带前导零**的月、日（例：`data/2026/12/7/IndexValuation.txt`）。
- 目录固定在项目已有的 `data/` 下，**不要新建 `rs_data/` 或其他顶层数据目录**。
- 每个文件夹**只放一个 `IndexValuation.txt`**，**不要生成任何同内容的 `.js` 副本、bundle、manifest 或其他打包文件**。曾做过的「全历史塞进单个 txt」「txt 的 JS 字符串包装」都是错误做法，不得重犯。

### 文件格式

- 用 `|` 分隔，首行为表头，之后**一行一个指数、一个交易日**；`DT` 为 `YYYYMMDD`，必须与该文件夹日期一致；`SECU_CODE` 为带市场后缀的代码（如 `000001.SH`）。
- 表头固定 16 列，顺序不可变：

```
SECU_CODE|DT|PE_TTM|PE_LYR|PB_LF|PB_MRQ|PE_PERCENTILE_5Y|PB_PERCENTILE_5Y|DIVIDEND_YIELD_TTM|RISK_PREMIUM|PE_TTM_EX_NEG|PB_LF_EX_NEG|CONSTITUENT_COUNT|LOSS_CONSTITUENT_COUNT|TOTAL_MARKET_CAP|FLOAT_MARKET_CAP
```

- 空单元格表示无数据（不填 `null` / `NaN` / `0`）；数值保留原始精度，不四舍五入；同一日内按 `config/indices.json` 的指数顺序排列。
- 字段定义以 `scripts/dataset_io.py` 的 `COLUMNS` 为准；前端列名/键名以 `config/dataset.json` 为准，两处需保持一致。

### 允许存在的辅助文件（均不含估值明细）

| 文件 | 作用 |
|---|---|
| `data/dates.txt` | 纯目录索引，每行一个 `YYYY/M/D`，按时间升序 |
| `data/meta.json` | 取数元信息 + 实时估值快照 |
| `config/dataset.json` | 表头、列名、内部键名、加载路径配置 |

### 增量更新规则

- `python scripts/fetch_valuation.py`：按 2 年分段调用 NeoData（动态生成到 `--end`，默认今天），**只补缺失的 (代码, 日期) 行**，绝不改动已有行；自动刷新 `data/dates.txt` 与 `data/meta.json`。`--force` 才原地刷新所拉代码的行，`--codes` 可只取部分指数。
- **指数池以 `config/indices.json` 为唯一来源**（脚本与页面都读它，NeoData 单次最多 10 个代码）。新增指数时只需在该配置末尾加一条并跑一次脚本：新指数的历史行会按日合并进已有的每日 txt，日内顺序仍按该配置排列，原有行保持字节不变。不得为此重建全历史文件。
- 手工补数据时，按上述格式放进对应日期文件夹，并在 `data/dates.txt` 末尾按序追加该目录（`scripts/serve.py` 会实时扫描目录树，本身不依赖索引）。
- 不得为了「刷新方便」重新生成全历史聚合文件或数据副本。

## 2. 网页数据读取规范

- 页面不引任何数据打包 JS；启动时读取 `config/dataset.json`、`config/indices.json`、`config/market_events.json`、`data/meta.json`。
- 优先 `GET /api/index-valuations`（`scripts/serve.py` 实时扫描目录树，返回「表头 + 全部每日数据行」的 `|` 文本，一次请求）。
- 纯静态托管无该接口时，读 `data/dates.txt`，并发 fetch 每个每日 txt 后合并成同样的文本。
- 两条路径共用 `assets/app.js` 的 `parseDataset()`：按 `|` 拆列、按 `SECU_CODE` 分组组装日频序列；图表逻辑不感知存储格式。
- 按日切分后 `file://` 双击不可用，必须用 `python scripts/serve.py` → `http://127.0.0.1:8000/`，或任意静态服务器；页面应给出提示，不要为此引入 JS 数据副本。

## 3. 常用命令

```bash
python scripts/fetch_valuation.py                              # 增量补数据
python scripts/fetch_valuation.py --codes 000688.SH --end 20261216  # 只补单个指数
python scripts/fetch_valuation.py --force                     # 原地刷新所拉代码的行
python scripts/serve.py                                      # 本地预览
git add -A && git commit -m "..." && git push origin master
```

## 4. 数据口径

- 指数 PE 为整体法（含亏损成分股），`PE_TTM_EX_NEG` 为剔除负值口径。
- `PE_PERCENTILE_5Y` / `PB_PERCENTILE_5Y` 是 NeoData 滚动 5 年窗口百分位；近10年水位为最新值快照，不作历史序列。
- 各指数起点不同：上证 2005-01-04、沪深300 2005-04-08、中证500 2007-01-15、创业板指 2010-06-01、中证1000 2014-10-17、科创50（000688.SH，上证科创板50成份指数）2020-07-23（指数发布日）。起点前不补该指数的行，也不需要补空值。
