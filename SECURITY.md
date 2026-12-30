# Security Policy

## Supported versions

Only the latest released version on `main` receives security fixes.

## Reporting a vulnerability

Email **info@timus.chat** with the details. Do not open a public issue, and do
not include real credentials, customer data or a working exploit against a
third-party deployment in the report.

Please include the affected file or route, the version or commit, and the steps
to reproduce. You will get an acknowledgement within 7 days and a fix or a
written assessment within 30 days.

## Scope notes

Carly is a local service bound to loopback. Two things are worth reporting if
you find them broken:

- The service binding to anything other than a loopback address, or a page
  being reachable without the workspace identity.
- Credentials leaking out of `data/connection.json` — into a page, a cache, a
  log, an export or the semantic pack. Remote settings are meant to be stored
  there with mode 600 and never returned to a page.

`data/`, `*.sqlite` and `data/connection.json` are outside the repository by
design. Never attach them to an issue or a pull request.

## 中文摘要

仅维护 `main` 上的最新版本。安全问题请发邮件到 info@timus.chat，不要开公开
issue，也不要在报告中附带真实凭据或客户数据。7 天内确认，30 天内给出修复或
书面结论。重点关注：本地服务是否只监听回环地址、`data/connection.json` 中的
凭据是否可能泄露到页面、缓存、日志或导出文件。
