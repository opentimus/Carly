import json
import re
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent / 'skills/ai-diagnosis-report'
sys.path.insert(0, str(ROOT / 'scripts'))
from generate_report import render, valuation
from contact_form import render as render_form
from serve_gateway import crm_body, report_with_company

CRM = {'url': 'https://example.test/table/add', 'appName': 'SPMP', 'tableName': '客户关系',
       'channel': 'TQD-006', 'contactField': 'S.联系人', 'token': 'raw-token'}


class Diagnosis(unittest.TestCase):
    def setUp(self):
        self.data = json.loads((HERE / 'auto.json').read_text(encoding='utf8'))

    def test_report(self):
        page = render(self.data)
        self.assertEqual(page.count('class="sec"'), 4)
        self.assertEqual(page.count('class="scene"'), 13)
        self.assertEqual(page.count('class="msg '), 4)
        for part in ['id="replay"', 'window.SCRIPTS=', '更多 7 个场景', '留痕：', '人只拍板']:
            self.assertIn(part, page)
        for part in ['现状', '目标态', '满分', '起步期', '建议先做', '诊断总结',
                     '走法', '13.6–15.6 万元', '决策', '口径', '毛利率', '只作档位标签',
                     '前置缺口', '查回款', '建变更单', '改任务', '缺陷指派', '首年投入',
                     '可释放产能', '测算 ROI', '兑现系数', '年人力盘子', '你自己的期望',
                     '差距', '管理方式', 'AI 深度', '下一级', '以上内容仅供参考，具体以合同标准为准']:
            self.assertIn(part, page)
        for part in ['六维成熟度', '雷达图', '待评估', '人天单价', '首年合计', '影响 × 难度矩阵',
                     '业务结构', '报价方式', '设备安装', '座舱',
                     '按 industry', '禁用词', '渲染前', 'target.profiles',
                     '达成率', '可多带项目', '年净收益', '人力节省', '年周转',
                     '倍校验带', '弗兰德 · 项目管理与 AI 分工']:
            self.assertNotIn(part, page)

    def test_target_note_client_facing(self):
        page = render(self.data)
        self.assertIn('以下场景按你的行业与业务构成挑选', page)
        self.assertIn('对话中的“对方”是企业内另一位成员', page)
        for leak in ('按 industry', '禁用词校验', '渲染前校验', 'data/scoring.json'):
            self.assertNotIn(leak, page)

    def test_scoring_probes(self):
        cfg = json.loads((ROOT / 'data/scoring.json').read_text(encoding='utf8'))
        for key in ('q6', 'q7', 'q8', 'q9', 'q10'):
            question = cfg['questions'][key]
            self.assertTrue(str(question.get('probe') or '').strip())
            self.assertTrue(str(question.get('effect') or '').strip())
            self.assertEqual(len(question['levels']), 5)
        for item in cfg['interview']:
            self.assertIn(item.get('type'), ('数据类', '记录类', '决策类'))
            self.assertTrue(str(item.get('followup') or '').strip())

    def test_summary_required(self):
        self.data.pop('summary')
        with self.assertRaises(ValueError):
            render(self.data)
        self.data['summary'] = ['一', '二']
        with self.assertRaises(ValueError):
            render(self.data)

    def test_margin_conflict(self):
        self.data['margin_quote'] = 30
        with self.assertRaises(ValueError):
            render(self.data)
        self.data['margin_quote'] = 18
        self.assertIn('可释放产能', render(self.data))

    def test_negative_net(self):
        self.data.update({'managers': 1, 'cost': 5000})
        page = render(self.data)
        self.assertIn('<b>未回本</b><span>测算 ROI（倍）</span>', page)
        self.assertIn('首年未回本', page)

    def test_value_monotonic(self):
        cfg = json.loads((ROOT / 'data/scoring.json').read_text(encoding='utf8'))
        rates = json.loads((ROOT / 'data/pricing.json').read_text(encoding='utf8'))
        low = json.loads(json.dumps(self.data))
        high = json.loads(json.dumps(self.data))
        for key in ('q6', 'q7', 'q8', 'q9', 'q10'):
            low['diagnosis'][key]['level'] = 1
            high['diagnosis'][key]['level'] = 5
        low_val = valuation(low, cfg, rates, 10)
        high_val = valuation(high, cfg, rates, 10)
        self.assertGreater(low_val['v'], high_val['v'])
        self.assertGreater(low_val['roi'], high_val['roi'])
        self.assertLess(high_val['gap'], low_val['gap'])

    def test_bandwidth_and_roi(self):
        cfg = json.loads((ROOT / 'data/scoring.json').read_text(encoding='utf8'))
        rates = json.loads((ROOT / 'data/pricing.json').read_text(encoding='utf8'))
        base = valuation(self.data, cfg, rates, 10)
        self.assertAlmostEqual(base['bandwidth'], 0.4)
        self.assertAlmostEqual(base['v'], base['pool'] * 0.4 * base['gap'] * base['factor'])
        # 可释放产能不再按行业档位打折
        for industry in ('海慈律师事务所', '汽车座舱研发', '软件开发与系统集成', '某军工涉密单位'):
            self.data['industry'] = industry
            self.assertAlmostEqual(valuation(self.data, cfg, rates, 10)['v'], base['v'])
        # 首年投入按人力盘子比例计且不低于成本底价；ROI 按实际结果计算
        self.assertAlmostEqual(base['total'], max(base['pool'] * rates.get('payrollShare', 0.04), base['floor'][1]))
        self.assertAlmostEqual(base['roi'], base['v'] / base['total'])
        self.assertGreaterEqual(base['total'], base['floor'][1])

    def test_expect_roi_compare(self):
        self.data['expectRoi'] = 0.5
        self.assertIn('高于期望', render(self.data))
        self.data['expectRoi'] = 20
        page = render(self.data)
        self.assertIn('低于期望', page)
        self.assertIn('增量收入', page)
        self.data['expectRoi'] = '3'
        with self.assertRaises(ValueError):
            render(self.data)

    def test_reliability_required(self):
        del self.data['reliability']
        with self.assertRaises(ValueError):
            render(self.data)
        self.data['reliability'] = {'describe': 1.5, 'owner': 0.5, 'proof': 0.5}
        with self.assertRaises(ValueError):
            render(self.data)
        self.data['reliability'] = {'describe': 0.4, 'owner': 0.4, 'proof': 0.4}
        self.assertIn('兑现系数', render(self.data))

    def test_industry_profile(self):
        page = render(self.data)
        self.assertNotIn('座舱', page)
        self.assertIn('缺陷指派', page)
        self.data['industry'] = '律所'
        page = render(self.data)
        for part in ['律师费台账', '追加委托单', '质控问题指派', '查回款']:
            self.assertIn(part, page)
        for part in ['座舱', '样机', '语音唤醒', '缺陷指派', '接口清单']:
            self.assertNotIn(part, page)
        self.data.pop('industry')
        self.data['company'] = '海慈律师事务所'
        self.assertIn('律师费台账', render(self.data))

    def test_banned_word(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        shutil.copytree(ROOT / 'data', root / 'data')
        (root / 'assets').symlink_to(ROOT / 'assets')
        path = root / 'data/scoring.json'
        cfg = json.loads(path.read_text(encoding='utf8'))
        cfg['target']['profiles']['律所']['links'][0]['demo'][0]['say'] = '这个月座舱该回款？'
        path.write_text(json.dumps(cfg, ensure_ascii=False), encoding='utf8')
        with self.assertRaises(ValueError):
            render(self.data, root)

    def test_weights(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        shutil.copytree(ROOT / 'data', root / 'data')
        (root / 'assets').symlink_to(ROOT / 'assets')
        path = root / 'data/scoring.json'
        path.write_text(json.dumps(dict(json.loads(path.read_text()), weights={'q6': 1})))
        with self.assertRaises(ValueError):
            render(self.data, root)

    def test_service_switch(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        shutil.copytree(ROOT / 'data', root / 'data')
        (root / 'assets').symlink_to(ROOT / 'assets')
        path = root / 'data/pricing.json'
        path.write_text(json.dumps(dict(json.loads(path.read_text()), maintenanceMonthly=0)))
        page = render(self.data, root)
        self.assertIn('10–12 万元', page)

    def test_company_required(self):
        self.data['company'] = ' '
        with self.assertRaises(ValueError):
            render(self.data)

    def test_duplicate_action(self):
        self.data['actions'][2]['name'] = self.data['actions'][0]['name']
        with self.assertRaises(ValueError):
            render(self.data)

    def test_action_count(self):
        self.data['actions'].pop()
        with self.assertRaises(ValueError):
            render(self.data)

    def test_task_range(self):
        self.data['actions'][0]['tasks']['Policy review'] = 30
        with self.assertRaises(ValueError):
            render(self.data)
        self.data['actions'][0]['tasks'] = {'未知动作': 3}
        with self.assertRaises(ValueError):
            render(self.data)

    def test_plan_count(self):
        self.data['plan'].pop()
        with self.assertRaises(ValueError):
            render(self.data)
        del self.data['plan']
        with self.assertRaises(ValueError):
            render(self.data)

    def test_interview_source(self):
        cfg = json.loads((ROOT / 'data/scoring.json').read_text(encoding='utf8'))
        interview = cfg['interview']
        self.assertEqual([item['round'] for item in interview], list(range(1, 11)))
        rounds = {'q6': [], 'q7': [], 'q8': [], 'q9': [], 'q10': []}
        for item in interview:
            for key in item.get('keys') or []:
                self.assertEqual(key in rounds, True)
                rounds[key].append(item['round'])
        self.assertEqual(rounds, {'q6': [2, 4], 'q7': [3, 8], 'q8': [3, 5], 'q9': [7], 'q10': [5]})
        skill = (ROOT / 'SKILL.md').read_text(encoding='utf8')
        for index, item in enumerate(interview, 1):
            self.assertTrue(str(item.get('prompt') or '').strip())
            self.assertRegex(skill, r'(?m)^%d\. \S' % index)
            self.assertTrue(str(item.get('followup') or '').strip())

    def test_diagnosis_scores(self):
        self.assertIn('起步期', render(self.data))
        for key in ('q6', 'q7', 'q8', 'q9', 'q10'):
            self.data['diagnosis'][key]['level'] = 6
            with self.assertRaises(ValueError):
                render(self.data)
            self.data['diagnosis'][key]['level'] = 3
            self.data['diagnosis'][key]['evidence'] = ' '
            with self.assertRaises(ValueError):
                render(self.data)
            self.data['diagnosis'][key]['level'] = 1
            self.data['diagnosis'][key]['evidence'] = '访谈事实'
        del self.data['diagnosis']['q10']
        with self.assertRaises(ValueError):
            render(self.data)

    def test_contact_form(self):
        page = render_form(CRM)
        for part in ['项目管理与 AI 分工诊断', '企业名称', "fetch('/submit'", 'id="report"',
                     '提交并查看报告']:
            self.assertIn(part, page)
        for part in ['id="skip"', 'Bearer ', CRM['url'], CRM['token'], 'S.客户', 'S.联系人',
                     '诊断总结', '年净收益', 'ROI', '起始档位', 'window.SCRIPTS=']:
            self.assertNotIn(part, page)
        self.assertNotIn('让弗兰德生成报告', page)
        with self.assertRaises(ValueError):
            render_form({})

    def test_report_only_after_submit(self):
        page = render_form(CRM)
        # 表单页不含任何一版报告；报告只能由 /submit 成功响应里的 report 字段注入。
        self.assertIn("typeof saved.report!=='string'", page)
        self.assertNotIn('window.SCRIPTS=', page)
        self.assertNotIn('id="export"', page)

    def test_report_with_company(self):
        page = report_with_company(self.data, '某活动公司')
        self.assertIn('<h1>某活动公司</h1>', page)
        self.assertIn('"某活动公司"', page)
        self.assertNotIn('<h1>某工程服务企业</h1>', page)

    def test_crm_body(self):
        payload = crm_body(CRM, '某活动公司', '13800000000')
        self.assertEqual(payload['appName'], CRM['appName'])
        self.assertEqual(payload['tableName'], CRM['tableName'])
        self.assertEqual(payload['record']['payloadFieldList'], [
            {'name': 'S.客户', 'value': '某活动公司'},
            {'name': 'S.渠道ID', 'value': CRM['channel']},
            {'name': CRM['contactField'], 'value': '13800000000'}])

    def test_export_excludes_credentials(self):
        crm = dict(CRM, token='SECRET-TOKEN-XYZ')
        self.assertNotIn('SECRET-TOKEN-XYZ', render(self.data))
        page = render_form(crm)
        self.assertNotIn('SECRET-TOKEN-XYZ', page)
        self.assertNotIn(CRM['url'], page)

    def test_contact_escaping(self):
        crm = dict(CRM, token='</script><script>alert(1)</script>')
        self.assertNotIn('</script><script>', render_form(crm))
        self.data['company'] = '</script><script>alert(1)</script>'
        page = render_form(CRM)
        self.assertNotIn('</script><script>', page)
        self.assertNotIn('alert(1)', page)

    def test_escaping(self):
        self.data['company'] = '<script>alert(1)</script>'
        page = render(self.data)
        self.assertEqual(page.count('<script>'), 2)
        self.assertIn('&lt;script&gt;alert(1)&lt;/script&gt;', page)
        self.assertIn('\\u003cscript\\u003ealert(1)\\u003c/script\\u003e', page)


if __name__ == '__main__':
    unittest.main()
