# FinScope · A 股交互行情看板

自然语言处理课程大作业阶段 3。[打开线上看板](https://finscope-course-demo-cheesefishy-2026.restfulaisle4.chatgpt.site/) · [查看代码仓库](https://github.com/Cheesefishy/nlp-stock-demo)

在搜索栏输入六位股票代码，例如 `600519`、`SZ300750`、`601318.SH`。点击星标可在当前浏览器保存自选股。点击右侧新闻可阅读原文，选择“查看全部”可查看阶段 2 的新闻清洗对照。

- **日 K** 初始显示近 60 个交易日，可查看最多 350 根不复权日线。**5 分钟**视图最多显示 240 根 K 线。**分时**视图展示最近一个交易日的分钟价格和每分钟成交量。
- K 线实体表示开盘价和收盘价，影线表示最高价和最低价。收盘不低于开盘时画红色，否则画绿色。分时成交量按相邻价格的方向着色。顶部涨跌额与涨跌幅以昨收为基准。
- 移动鼠标或触摸图表可联动查看时间、价格、成交量和指标。滚轮缩放，拖动平移，也可以使用范围按钮。点击 MA、BOLL 和 MACD 可单独切换指标。短序列缺少完整窗口时显示“—”。
- 行情来自[腾讯证券](https://gu.qq.com/sh600519)，按需抓取，可能延迟。价格单位为元，成交量单位为手，分时成交量由累计成交量差分得到。分时只保留 09:30–11:30 和 13:00–15:00。停牌、新上市或数据源未覆盖时可能没有完整序列。

## 本地运行

使用 Python 3.7+ 标准库，在仓库根目录执行以下命令。Windows 的 Conda 环境需要先激活，确保 `python -c "import ssl, sqlite3"` 可运行。

```powershell
python backend/server.py
```

打开 <http://127.0.0.1:8000/>。本地服务和线上 Worker 共用同一套 HTML、CSS 和 JavaScript。前端只负责交互和 SVG 绘制，指标在后端用完整时间序列计算，缩放不改变结果。

## 计算方法

- **MA** 为最近 5、10、20 个周期收盘价的算术平均值，分时使用分钟价格。
- **[布林带](https://www.fidelity.com/learning-center/trading-investing/technical-analysis/technical-indicator-guide/bollinger-bands)** 以 MA20 为中轨，上下轨为中轨加减两倍的 20 周期总体标准差。
- **[MACD](https://www.investor.org.cn/xxzx/tjzl/tjnrgmjytx/bk/jcdb/202302/P020230222415326090585.pdf#page=274)** 的 EMA 以首个收盘价初始化，平滑系数为 `2/(N+1)`。DIF 为 EMA12 减 EMA26，DEA 为 DIF 的 9 周期 EMA，柱值为 `2 × (DIF − DEA)`。中间值保留原始精度，接口返回四位小数。

## 服务接口与缓存

| 路径 | 内容 |
| --- | --- |
| `/api/market?symbol=600519&period=day` | 最新报价、时间、开高低收、成交量及指标，周期支持 `day`、`m5`、`minute`。传入 `preview=1` 可只返回报价和近 24 个收盘价 |
| `/api/news?q=600519` | 东方财富新闻、媒体、原文链接、清洗前后的标题和摘要及过滤计数 |
| `/api/health` | 服务状态及数据源名称 |
| `/api/stock?symbol=AAPL` | 阶段 1 的兼容接口，返回原有模拟样例，行情看板不调用此接口 |

行情按代码和周期缓存 60 秒。`live` 表示本次从上游获取，`cache` 表示复用近期结果。上游失败时优先使用上一次成功的数据，其次读取 `backend/snapshots/` 中五只默认自选股的真实历史快照，页面会标记 `stale` 和对应日期。没有快照时明确报错。需要更新备用文件时可联网执行 `python tests/capture.py`。

新闻来自[东方财富新闻搜索](https://so.eastmoney.com/News/s?KeyWord=600519)。对首批最多 10 条记录剥离 HTML 标签、解码实体、合并空白，按文章编号、规范化链接或清洗后标题去重。本地 Python 服务将原始与清洗后文本持久化到 `data/news.sqlite3`（可用 `FINSCOPE_NEWS_DB` 修改），线上 Worker 使用进程内缓存，均在 3 分钟内复用结果。

## 验证与构建

```powershell
python tests/smoke.py
node site/build.mjs
node tests/worker.mjs
```

第一条命令离线验证 Python 接口、指标样例、缓存回退和新闻入库。后两条命令使用 Node.js 22+ 构建 `dist/server/index.js` 并离线验证线上 Worker 的同一组指标与接口。只运行 Python 服务时无需 Node.js。验证联网查询时可试用默认自选以外的 `601318`，观察数据来源、交易日期和不同周期的读数。

仅供课程学习，不构成投资建议。
