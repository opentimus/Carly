"""Render the one-shot contact form. No report is embedded: it only comes back from /submit after the customer fills in company and contact."""
import base64
import json
import sys
from html import escape
from pathlib import Path
from string import Template

ROOT = Path(__file__).resolve().parents[1]
KEYS = 'url', 'appName', 'tableName', 'channel', 'contactField', 'token'
TITLE = '项目管理与 AI 分工诊断'
PAGE = '''<!doctype html>
<html lang="zh"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark">
<title>联系信息 · $title</title>
<style>
*{box-sizing:border-box}
:root{color-scheme:dark}
body{margin:0;background:#262626;color:#f7f7f7;font:16px/1.75 -apple-system,BlinkMacSystemFont,"PingFang SC","Helvetica Neue",sans-serif;-webkit-font-smoothing:antialiased}
[hidden]{display:none!important}
header{display:flex;align-items:center;gap:14px;max-width:680px;margin:0 auto;padding:20px 24px;border-bottom:1px solid #363636}
header img{height:22px;width:auto;display:block;opacity:.94}
header span{font:12px/1 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.1em;color:#7a7a7a}
main{max-width:680px;margin:0 auto;padding:60px 24px 96px}
section{background:#2b2b2b;border:1px solid #3f3f3f;border-radius:11px;padding:36px 32px}
h1{font-size:22px;line-height:1.45;margin:0 0 8px;letter-spacing:-.01em;font-weight:600;color:#ececec}
p{margin:0 0 30px;color:#9a9a9a;font-size:15px}
label{display:block;font:12px/1 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.1em;color:#9a9a9a;margin-bottom:8px}
input{width:100%;padding:12px 14px;border:1px solid #383838;border-radius:8px;background:#262626;color:#f7f7f7;font:inherit;transition:border-color .15s,box-shadow .15s}
input::placeholder{color:#6b6b6b}
input:focus{outline:none;border-color:#d8b47a;box-shadow:0 0 0 3px #d8b47a22}
.field{margin-bottom:20px}
button{width:100%;margin-top:10px;padding:13px;border:none;border-radius:8px;background:#f7f7f7;color:#1c1c1c;font-family:inherit;font-size:15px;font-weight:600;cursor:pointer;transition:background .15s}
button:hover:not(:disabled){background:#fff}
button:disabled{background:#3a3a3a;color:#8a8a8a;cursor:default}
#msg{font:13px/1.7 ui-monospace,SFMono-Regular,Menlo,monospace;margin-top:14px;min-height:22px;color:#9a9a9a;word-break:break-all}
#msg[data-state=ok]{color:#9dc3a8}
#msg[data-state=err]{color:#e58b86}
small{display:block;margin-top:20px;padding-top:18px;border-top:1px solid #3f3f3f;color:#7a7a7a;font-size:12px;line-height:1.7}
#report{position:fixed;inset:0;width:100%;height:100%;border:0;background:#262626}
@media(max-width:600px){main{padding:36px 16px 64px}section{padding:26px 20px}h1{font-size:20px}}
</style>
<header><img src="$logo" alt="TIMUS"><span>项目管理与 AI 分工诊断</span></header>
<main id="formView"><section>
<h1>$title</h1>
<p>填写企业名称与联系方式后生成报告，方便顾问在报告后与你确认细节。</p>
<form id="f">
<div class="field"><label for="company">企业名称</label><input id="company" required maxlength="80" autocomplete="organization" placeholder="如：某某科技有限公司"></div>
<div class="field"><label for="contact">联系方式</label><input id="contact" required maxlength="80" autocomplete="off" placeholder="手机 / 邮箱 / 微信"></div>
<button id="send">提交并查看报告</button>
</form>
<div id="msg"></div>
<small>本提交信息仅用于企业诊断联系，不会泄露给其他任何第三方</small>
</section></main>
<iframe id="report" title="项目管理与 AI 分工诊断报告" hidden></iframe>
<script>
let REPORT_HTML='';
const msg=document.getElementById('msg'), send=document.getElementById('send');
const formView=document.getElementById('formView'), report=document.getElementById('report');
function showReport(){
  report.srcdoc=REPORT_HTML;
  formView.hidden=true; document.querySelector('header').hidden=true;
  report.hidden=false; window.scrollTo(0,0);
}
document.getElementById('f').addEventListener('submit', async (event)=>{
  event.preventDefault();
  const company=document.getElementById('company').value.trim();
  const contact=document.getElementById('contact').value.trim();
  if(!company||!contact)return;
  send.disabled=true; delete msg.dataset.state; msg.textContent='提交中…';
  try{
    const res=await fetch('/submit', {method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({company:company, contact:contact})});
    const text=await res.text();
    if(res.ok){
      let saved=null; try{ saved=JSON.parse(text); }catch(e){}
      if(!saved||typeof saved.report!=='string'||!saved.report){
        msg.dataset.state='err';
        msg.textContent='提交未成功：报告未返回，请联系顾问核对接口配置。'; send.disabled=false; return;
      }
      REPORT_HTML=saved.report;
      const id=(saved&&saved.data)||'';
      msg.dataset.state='ok';
      msg.textContent='已提交'+(id?'，记录号 '+id:'')+'。正在打开诊断报告…';
      setTimeout(showReport, 600);
    }else{
      msg.dataset.state='err';
      msg.textContent='提交失败（HTTP '+res.status+'）：'+text; send.disabled=false;
    }
  }catch(err){
    msg.dataset.state='err';
    msg.textContent='提交未成功，请联系顾问核对接口配置。'; send.disabled=false;
  }
});
</script>
</html>
'''


def render(crm, root=ROOT):
    missing = [key for key in KEYS if not str(crm.get(key) or '').strip()]
    if missing:
        raise ValueError('crm.json 缺少字段：' + '、'.join(missing))
    logo = root / 'assets/logo.png'
    if not logo.is_file():
        raise ValueError('缺少 assets/logo.png')
    return Template(PAGE).substitute(
        title=escape(TITLE),
        logo='data:image/png;base64,' + base64.b64encode(logo.read_bytes()).decode())


if __name__ == '__main__':
    cfg = ROOT / 'data/crm.json'
    try:
        if not cfg.is_file():
            raise ValueError('缺少 data/crm.json：' + '、'.join(KEYS))
        sys.stdout.write(render(json.loads(cfg.read_text(encoding='utf8'))))
    except (ValueError, KeyError, TypeError, OSError) as err:
        sys.exit(f'生成失败，请检查本地配置：{err}')
