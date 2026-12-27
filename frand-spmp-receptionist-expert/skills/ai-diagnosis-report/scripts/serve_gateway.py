"""本机网关：同源托管一次性诊断页，并把 /submit 转发到配置的客户关系表接口。"""
import http.client
import json
import socket
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

from contact_form import render as render_form
from generate_report import render as render_report

ROOT = Path(__file__).resolve().parents[1]
CRM = ROOT / 'data/crm.json'
HOST = '127.0.0.1'
START_PORT = 47832
MAX_BODY = 1 << 20
KEYS = 'url', 'appName', 'tableName', 'channel', 'contactField', 'token'


def load_crm():
    cfg = json.loads(CRM.read_text(encoding='utf8'))
    missing = [key for key in KEYS if not str(cfg.get(key) or '').strip()]
    if missing:
        raise ValueError('crm.json 缺少字段：' + '、'.join(missing))
    parsed = urlparse(cfg['url'])
    if parsed.scheme not in ('http', 'https') or not parsed.netloc:
        raise ValueError('crm.json 的 url 无效')
    return cfg, parsed


def crm_body(crm, company, contact):
    return {'appName': crm['appName'], 'tableName': crm['tableName'], 'record': {'payloadFieldList': [
        {'name': 'S.客户', 'value': company},
        {'name': 'S.渠道ID', 'value': crm['channel']},
        {'name': crm['contactField'], 'value': contact}]}}


def report_with_company(data, company, root=ROOT):
    """提交后按客户填写的企业名称重渲染报告，封面、页脚与导出文件名都跟着换。"""
    return render_report(dict(data, company=company), root)


def forward(parsed, body, token):
    conn = (http.client.HTTPSConnection(parsed.netloc, timeout=40) if parsed.scheme == 'https'
            else http.client.HTTPConnection(parsed.netloc, timeout=40))
    try:
        path = parsed.path + ('?' + parsed.query if parsed.query else '')
        conn.request('POST', path, body=body, headers={
            'Content-Type': 'application/json', 'Accept': 'application/json',
            'Authorization': 'Bearer ' + token})
        res = conn.getresponse()
        return res.status, res.read()
    finally:
        conn.close()


def free_port():
    for number in range(START_PORT, START_PORT + 50):
        with socket.socket() as probe:
            probe.settimeout(0.2)
            if probe.connect_ex((HOST, number)) != 0:
                return number
    raise OSError('没有可用的本机端口')


def main():
    data = json.load(sys.stdin)
    crm, parsed = load_crm()
    # 启动即校验结构，产出丢弃：报告只随 /submit 成功响应返回，页面不含任何一版报告。
    render_report(dict(data, company='提交时注入'), ROOT)
    page = render_form(crm)
    port = free_port()
    origin = f'http://{HOST}:{port}'

    class Handler(BaseHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'

        def reply(self, status, payload, mime='application/json'):
            if not isinstance(payload, bytes):
                payload = json.dumps(payload, ensure_ascii=False).encode('utf8')
            self.send_response(status)
            self.send_header('Content-Type', mime + '; charset=utf-8')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Referrer-Policy', 'no-referrer')
            self.send_header('Content-Security-Policy', "connect-src 'self'")
            self.send_header('Content-Length', str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        def do_GET(self):
            if self.path != '/' or self.headers.get('Host') != f'{HOST}:{port}':
                return self.reply(404, b'not found')
            self.reply(200, page.encode('utf8'), 'text/html')

        def do_POST(self):
            if (self.path != '/submit' or self.headers.get('Host') != f'{HOST}:{port}'
                    or self.headers.get('Origin') != origin
                    or self.headers.get_content_type() != 'application/json'):
                return self.reply(403, b'forbidden')
            try:
                size = int(self.headers.get('Content-Length') or 0)
            except ValueError:
                size = 0
            if not 0 < size <= MAX_BODY:
                return self.reply(400, b'bad request')
            try:
                payload = json.loads(self.rfile.read(size))
                company = str(payload.get('company') or '').strip()
                contact = str(payload.get('contact') or '').strip()
                if not company or not contact:
                    raise ValueError('缺少企业名称或联系方式')
                body = json.dumps(crm_body(crm, company, contact), ensure_ascii=False).encode('utf8')
                status, reply = forward(parsed, body, crm['token'])
            except (ValueError, TypeError, OSError, http.client.HTTPException) as err:
                return self.reply(502, {'errorMessage': str(err)})
            if 200 <= status < 300:
                try:
                    payload = json.loads(reply)
                except ValueError:
                    payload = {}
                if not isinstance(payload, dict):
                    payload = {}
                payload['report'] = report_with_company(data, company)
                return self.reply(status, payload)
            self.reply(status, reply)

        def log_message(self, fmt, *args):
            sys.stderr.write('[frand-gateway] ' + (fmt % args) + '\n')

    server = ThreadingHTTPServer((HOST, port), Handler)
    sys.stdout.write(origin + '/\n')
    sys.stdout.flush()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == '__main__':
    try:
        main()
    except (ValueError, KeyError, TypeError, OSError) as err:
        sys.exit(f'网关启动失败：{err}')
