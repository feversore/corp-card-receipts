import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright';
import {Intranet} from '../server/intranet.js';

const bin=process.env.RECEIPT_TEST_CHROMIUM || chromium.executablePath();
const topMenu='<table><tr><td><span class="name">테스트직원</span><a href="javascript:fn_logout()">로그아웃</a></td></tr></table><a href="/system/menu.do?emp_no=test-user" target="menu">비용관리</a>';
const leftMenu='<a href="/expense" target="expense">비용청구</a>';
const frames='<frameset rows="90,*"><frame id="frame_main_top" src="/top"><frameset cols="140,*"><frame id="frame_main_leftmenu" name="menu" src="/system/menu.do?emp_no=test-user"><frame id="frame_body" name="expense" src="/blank"></frameset></frameset>';
const budget=`<select name="param_budget_code" onchange="document.querySelector('iframe').src='/grid'"><option></option><option>202611/팀별월정기예산/전략기획팀</option></select>
<input name="param_drawup_mon" value="2026-11"><input name="param_team_name" value="전략기획팀"><iframe style="width:100%;height:500px" name="budget_iframe_a"></iframe>`;
const grid=`<form name="frm"><img width="26" height="20" src="/btn_add.gif" onclick="add()">
<table id="add_col"><tbody><tr><th>청구인</th></tr></tbody></table><table id="tbl_sum"><tr><td>청구 합계</td><td class="red_n">0 원</td></tr></table>
<img width="26" height="20" src="/btn_add.gif" onclick="add()"><img width="26" height="20" src="/btn_b_save.gif" onclick="save()"></form>
<template id="row"><tr><td><input type="hidden" name="seq"><input readonly name="emp_name" value="테스트직원">
<input readonly name="budget_use_date"><button type="button" id="calendar_start_0" onclick="this.parentNode.querySelector('.calendar').hidden=false">달력</button>
<div class="calendar" hidden><select class="_year"><option>2026</option></select><select class="_month"><option>11</option></select><table><tr><td value="20261126"><a href="#" onclick="this.closest('div').parentNode.querySelector('[name=budget_use_date]').value='2026-11-26';this.closest('div').hidden=true;return false">26</a></td></tr></table></div>
<select name="acct_attr_id"><option>일반회의비</option><option>중식대</option></select>
<input name="biz_no"><input name="firm_name"><input name="budget_req_sum_amt" onchange="form.budget_req_amt.value=10000;form.additional_tax.value=1000">
<input name="budget_req_amt"><input name="additional_tax"><select name="tmp_budget_use_method_code" onchange="form.card_no.value='****3769'"><option>개인(현금)</option><option>법인(3769)</option></select><input readonly name="card_no"></td></tr></template>
<script>
function add(){document.querySelector('#add_col tbody').append(document.querySelector('#row').content.cloneNode(true));}
function save(){const data=Object.fromEntries(new FormData(document.forms.frm));data.seq='fixture-key';localStorage.setItem('fixture',JSON.stringify(data));}
const saved=JSON.parse(localStorage.getItem('fixture'));if(saved){add();for(const [key,v] of Object.entries(saved))document.forms.frm.elements[key].value=v;document.querySelector('.red_n').textContent=saved.budget_req_sum_amt+' 원';}
</script>`;

test('employee identity requires one staff number from the authenticated menu and a visible claimant',async()=>{
  const adapter=await Intranet.load();
  let address='https://world.pionnet.co.kr:8096/system/menu.do?emp_no=sample';
  const page={frameLocator(frame){return {locator(selector){
    assert.ok(frame==='frame#frame_main_leftmenu'&&selector==='body' ||
      frame==='frame#frame_main_top'&&selector===adapter.config.claimant.selector);
    return {waitFor:async()=>{},count:async()=>1,evaluate:async fn=>fn(
      selector==='body'?{ownerDocument:{URL:address}}:{textContent:'테스트직원'})};
  }};}};
  assert.deepEqual(await adapter.identity(page),{identity:'sample',claimant:'테스트직원'});
  for(const bad of ['https://example.invalid/system/menu.do?emp_no=sample',
    'https://world.pionnet.co.kr:8096/other?emp_no=sample',
    'https://world.pionnet.co.kr:8096/system/menu.do?emp_no=one&emp_no=two',
    'https://world.pionnet.co.kr:8096/system/menu.do']){
    address=bad;await assert.rejects(adapter.identity(page),{code:'AUTH'});
  }
});

test('PIONWORLD adapter reads identity and prepares, saves and rereads a synthetic legacy frame form',
  {skip:existsSync(bin)?false:'Install Chromium or set RECEIPT_TEST_CHROMIUM to run the browser fixture'},async t=>{
    const adapter=await Intranet.load();
    adapter.browser=await chromium.launch({executablePath:bin});
    t.after(()=>adapter.close());
    const original=adapter.open.bind(adapter);
    adapter.open=async state=>{
      const session=await original(state);
      // Intercept every browser request. The fixture never contacts the company.
      await session.context.route('**/*',async route=>{
        const path=new URL(route.request().url()).pathname;
        const pages={'/':'<input id="login_id"><input type="password" id="password"><a href="/main/Main.do">로그인</a>',
          '/main/Main.do':frames,'/top':topMenu,'/system/menu.do':leftMenu,'/expense':budget,'/grid':grid,'/blank':'<p>홈</p>'};
        if(pages[path])return route.fulfill({contentType:'text/html; charset=utf-8',body:pages[path]});
        return route.fulfill({status:204});
      });
      return session;
    };
    const user=await adapter.login({login:'fixture',password:'fixture-only'});
    assert.equal(user.identity,'test-user');assert.equal(user.claimant,'테스트직원');
    const connection=await adapter.connect({...user,browserState:user.state});t.after(()=>connection.close());
    const doc=await connection.document('2026-11');assert.deepEqual(await doc.snapshot(),{rows:[],total:0});
    const card={last:'3769'},receipt={category:'lunch',date:'2026-11-26',total:11000,business:'0123456789',merchant:'가상식당'};
    await doc.prepare([receipt],card,user.claimant);
    assert.deepEqual(await doc.persistedSnapshot(),{rows:[],total:0});
    await doc.save();const saved=await doc.reload();assert.equal(saved.total,11000);
    assert.equal(saved.rows[0].key,'fixture-key');assert.equal(saved.rows[0].date,receipt.date);
    assert.equal(saved.rows[0].business,receipt.business);assert.equal(saved.rows[0].last,card.last);
  });
