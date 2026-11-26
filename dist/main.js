import {createApp} from './app.js';
createApp().catch(()=>{document.querySelector('#app').textContent='앱을 열지 못했습니다. 브라우저 저장공간과 연결을 확인해 주세요.';});
