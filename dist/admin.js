const form=document.querySelector('#approve'), list=document.querySelector('#devices'), notice=document.querySelector('#notice');
async function devices(body){
  const response=await fetch('/api/admin/devices',body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{});
  if(response.status===403){document.querySelector('#signin').hidden=false;form.hidden=true;list.replaceChildren();}
  if(!response.ok)throw Error((await response.json()).message||'기기 승인 요청을 처리하지 못했습니다.');
  return response.json();
}
async function refresh(){
  const data=await devices();
  form.hidden=false;
  list.replaceChildren();
  for(const device of data.devices){
    const li=document.createElement('li'), revoke=document.createElement('button');
    li.append(device.label+' · '+device.code.slice(-4)+' ');
    revoke.textContent='승인 해제';
    revoke.onclick=async()=>{
      if(!confirm(device.label+' 기기의 승인을 해제할까요?'))return;
      try{await devices({action:'revoke',code:device.code});await refresh();notice.textContent='승인을 해제했습니다.';}catch(e){notice.textContent=e.message;}
    };
    li.append(revoke);list.append(li);
  }
}
form.onsubmit=async event=>{
  event.preventDefault();
  const data=new FormData(form);
  try{await devices({action:'approve',label:data.get('label'),code:data.get('code').replace(/[\s-]/g,'').toUpperCase()});await refresh();form.reset();notice.textContent='승인했습니다. 직원 앱에서 승인 확인을 눌러주세요.';}catch(e){notice.textContent=e.message;}
};
refresh().catch(e=>notice.textContent=e.message);
