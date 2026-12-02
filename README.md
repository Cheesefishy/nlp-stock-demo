# FinScope：股票代码查询原型

课程演示项目。前端输入股票代码，向独立后端发起 HTTP 请求，后端返回 JSON，页面展示价格、涨跌额及 30 点走势。所有行情均为固定 Mock 数据，**非实时行情**。

## 本地启动

需要 Python 3.7+，无第三方依赖。在两个终端中分别运行：

```powershell
cd backend
python server.py
```

```powershell
cd frontend
python -m http.server 5173
```

浏览器访问 <http://localhost:5173>。后端健康检查：<http://localhost:8000/api/health>。

支持 `AAPL`、`MSFT`、`NVDA`、`TSLA`、`SH600519`、`SZ000001`。输入不存在的代码可查看错误处理。前端默认访问 `http://localhost:8000`；部署时在 `app.js` 之前注入 `window.FINSCOPE_API_URL`，并将后端环境变量 `CORS_ORIGIN` 设为前端实际域名。

## 接口

- `GET /api/stock?symbol=AAPL`：200，返回股票名称、市场、币种、演示价格、涨跌、30 点历史序列和 Mock 标识。
- 不合法代码：400；未收录代码：404；`GET /api/health`：200。

## 验证

```powershell
python tests/smoke.py
```

脚本会启动临时端口上的后端，校验正常查询、参数错误、未知代码、CORS 响应和静态页面可读取。
