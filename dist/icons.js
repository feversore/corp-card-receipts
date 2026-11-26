const paths={
 receipt:'<path d="M5 3h14v18l-2.4-1.6-2.2 1.6-2.4-1.6-2.3 1.6-2.3-1.6L5 21z"/><path d="M8.4 8h7.2m-7.2 4h7.2m-7.2 4h3.5"/>',
 camera:'<path d="M3.5 7h4l1.6-2.5h5.8L16.5 7h4v12.5h-17z"/><circle cx="12" cy="13" r="3.3"/>',
 chevron:'<path d="m9 5 7 7-7 7"/>', back:'<path d="m14 5-7 7 7 7"/>',
 gear:'<path d="m10 3-.6 2.1-1.7.9-2.1-.6-1.9 3.2 1.6 1.5v2.1l-1.6 1.6 1.9 3.3 2.1-.6 1.8 1 .5 2.2h4l.6-2.2 1.7-1 2.1.6 1.9-3.3-1.6-1.6v-2.1l1.6-1.5-1.9-3.2-2.1.6-1.7-.9L14 3z"/><circle cx="12" cy="11.7" r="3"/>',
 meet:'<circle cx="8" cy="8" r="2.7"/><path d="M2.3 18c.2-3.3 2.2-5.3 5.7-5.3s5.5 2 5.8 5.3M16 6.2a2.6 2.6 0 0 1 0 5.1m.3 2.3c2.8.2 4.5 1.8 5 4.4M3 20.2h18"/>',
 lunch:'<path d="M2 11.5h20c-.7 4.1-4.2 7.3-10 7.3s-9.3-3.2-10-7.3zm6.6 9h7M6.9 8.3c-1.5-2.1 1.8-2.6.4-4.8M12 8.3c-1.5-2.1 1.8-2.6.4-4.8M17 8.3c-1.5-2.1 1.8-2.6.4-4.8"/>',
 night:'<path d="M2.2 13.1h19.6c-.7 3.6-4.1 6.4-9.8 6.4s-9.1-2.8-9.8-6.4zM9 21.2h6M13.4 3a4.3 4.3 0 1 0 4.9 5.6A4.5 4.5 0 0 1 13.4 3zM6.5 5.5v3m-1.5-1.5h3"/>',
 clock:'<circle cx="12" cy="12" r="8.2"/><path d="M12 7v5l3.2 1.7"/>', alert:'<path d="m12 3 9 17H3L12 3zM12 9v4m0 3v.1"/>', check:'<circle cx="12" cy="12" r="8.6"/><path d="m7.8 12 2.8 2.9 5.7-6"/>',
 layers:'<path d="M5 5h13v13H5zM8.5 21h13V8"/>', photos:'<rect x="3" y="4.5" width="18" height="15" rx="2"/><circle cx="8" cy="9" r="1.2"/><path d="m4 17 5-5 4 3 3.5-4 4 4"/>'
};
let sequence=0;
export const icon=n=>{
  const colors={lunch:['#eea22d','#c66009'],meet:['#4787ee','#3947b2'],night:['#aa6cdd','#6c25b4']}[n],id='icon-gradient-'+(++sequence);
  const defs=colors?'<defs><linearGradient id="'+id+'" x2="0" y2="1"><stop stop-color="'+colors[0]+'"/><stop offset="1" stop-color="'+colors[1]+'"/></linearGradient></defs>':'';
  return '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">'+defs+'<g'+(colors?' stroke="url(#'+id+')"':'')+'>'+paths[n]+'</g></svg>';
};

