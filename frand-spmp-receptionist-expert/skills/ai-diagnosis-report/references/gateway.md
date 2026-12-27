# 一次性页面：提交、回写与报告

十轮答完按同一份完整输入 JSON 启动本机网关（在项目根目录执行，标准输入传 JSON）：

```sh
python3 skills/ai-diagnosis-report/scripts/serve_gateway.py < input.json
```

命令输出 `http://127.0.0.1:<port>/` 并持续运行；把该 URL 发给客户，不在 `outputs/` 生成 HTML 文件。网关只监听 127.0.0.1，页面初始只有联系信息表单（企业名称 + 联系方式），不含报告内容；提交时把 `POST /submit` 转发到 `data/crm.json` 配置的低代码表：企业名称写入 `S.客户`，联系方式写入 `contactField`。上传成功后由服务端用客户填写的企业名称重渲染报告，随响应返回，同页切换为报告视图；失败显示 HTTP 状态与原始报错，不退回占位报告。报告视图右上角有“导出”按钮，点击后在客户本机下载单文件 HTML。

**提交前不出报告**：报告 HTML 只能来自 `/submit` 成功响应里的 `report` 字段，页面不再内嵌任何一版报告。因此十轮答完到提交之间，不得运行 `generate_report.py` 出 HTML、不得截图或口述分数、档位、ROI 与净收益；`generate_report.py` 只保留 `--check` 做结构校验。等客户告知已提交，再进入下一步；客户明确表示不提交时按对话约定处理，不阻塞。

`data/crm.json` 含凭证，只存本地且已 gitignore，不要发给客户或提交仓库；网关只读取它并注入 `Authorization`，页面与导出的 HTML 均不含凭证。字段：`url`、`appName`、`tableName`、`channel`（渠道ID）、`contactField`（存联系方式的字段名，当前为 `S.联系人`，须与低代码表一致，否则该值会被静默丢弃）、`token`（不含 `Bearer ` 前缀）。缺文件或字段时报错即停，不要改用其他通道写入，也不要替客户编造企业名称或联系方式。
