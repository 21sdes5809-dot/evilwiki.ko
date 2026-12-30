/* 나무마크 파서. 전역 docs, esc, pageTitle 사용 */
const safeStyle = s => /url|expression|position|@|\\|&#/i.test(s) ? '' : esc(s);
const color1 = c => /^#([0-9a-f]{3}){1,2}$/i.test(c) ? c : c.replace(/[^a-z]/gi,'');
const color = c => { const [a,b] = c.split(',').map(x=>color1(x.trim())); return b ? `light-dark(${a},${b})` : a; };
const size = v => /^\d+(\.\d+)?(px|%|em)?$/.test(v) ? (/\d$/.test(v) ? v+'px' : v) : '';
const opts = a => Object.fromEntries(a.map(p=>p.split('=')).filter(p=>p[1]!==undefined).map(([k,...v])=>[k.trim(),v.join('=').trim()]));
const VIDEO = {youtube:'https://www.youtube.com/embed/', nicovideo:'https://embed.nicovideo.jp/watch/', vimeo:'https://player.vimeo.com/video/', kakaotv:'https://tv.kakao.com/embed/player/cliplink/', navertv:'https://tv.naver.com/embed/'};

function render(src){
  const ctx = {stash:[], notes:[], shown:0, heads:[], cats:[], level:[]};
  const keep = h => '\u0001'+(ctx.stash.push(h)-1)+'\u0001';

  function include(s, depth){
    return s.replace(/\[include\(((?:\[\[[^\]]*\]\]|[^\[\]])*?)\)\]/g, (_,a)=>{
      const [name,...args] = a.split(/(?<!\\),/);
      const t = docs[name.trim()]?.text, v = opts(args.map(x=>x.replace(/\\,/g,',')));
      if(t===undefined || depth>3) return '';
      return include(t.replace(/@([\w가-힣]+)(?:=([^@\n]*))?@/g, (_,k,d)=>v[k] ?? d ?? ''), depth+1);
    });
  }
  function braces(s){
    let out='', i=0;
    while(i<s.length){
      if(s[i]==='\\'){ out+=s.slice(i,i+2); i+=2; continue; }
      if(s.startsWith('{{{',i)){
        let d=1, j=i+3;
        while(j<s.length && d){ if(s.startsWith('{{{',j)){d++;j+=3} else if(s.startsWith('}}}',j)){d--;j+=3} else j++; }
        if(!d){ out+=keep(brace(s.slice(i+3,j-3))); i=j; continue; }
      }
      out+=s[i++];
    }
    return out;
  }
  const sub = s => blocks(braces(s));
  function brace(b){
    let m;
    if(m=b.match(/^#!wiki([^\n]*)\n?([\s\S]*)$/)){
      const st=m[1].match(/(?<!dark-)style=(["'])(.*?)\1/);
      return `<div style="${st?safeStyle(st[2]):''}">${sub(m[2])}</div>`;
    }
    if(m=b.match(/^#!folding([^\n]*)\n?([\s\S]*)$/)) return `<details><summary>${inline(m[1].trim()||'펼치기')}</summary>${sub(m[2])}</details>`;
    if(m=b.match(/^#!syntax\s+\S+\n([\s\S]*)$/)) return `<pre><code>${esc(m[1])}</code></pre>`;
    if(m=b.match(/^#!html\s([\s\S]*)$/)) return window.DOMPurify && !/^(사용자|연습장):/.test(pageTitle) ? DOMPurify.sanitize(m[1],{FORBID_TAGS:['style','form','input'],FORBID_ATTR:['style']}) : esc(m[1]);
    if(m=b.match(/^([+-])([1-5])\s([\s\S]*)$/)) return `<span style="font-size:${100+(m[1]=='+'?20:-10)*m[2]}%">${inline(braces(m[3]))}</span>`;
    if(m=b.match(/^(#\w+(?:,#\w+)?)\s([\s\S]*)$/)) return `<span style="color:${color(m[1])}">${inline(braces(m[2])).replace(/\n/g,'<br>')}</span>`;
    return b.includes('\n') ? `<pre>${esc(b.replace(/^\n/,''))}</pre>` : `<code>${esc(b)}</code>`;
  }
  function link(target,label){
    if(target.startsWith('파일:')){
      const name=target.slice(3), url=/^https:\/\//.test(name) ? name : (docs[target]?.text||'').trim();
      if(!/^https:\/\/\S+$/.test(url)) return `<a class="new" href="#w/${encodeURIComponent(target)}">${esc(target)}</a>`;
      const o=opts((label||'').split(/[&|]/)), al={left:'float:left',right:'float:right',center:'display:block;margin:auto'}[o.align]||'';
      return `<img src="${esc(url)}" alt="${esc(name)}" style="${al};width:${size(o.width||'')};height:${size(o.height||'')};background:${color(o.bgcolor||'')}">`;
    }
    if(target.startsWith('분류:')){ const c=target.slice(3).replace(/#.*/,''); if(!ctx.cats.includes(c)) ctx.cats.push(c); return ''; }
    const text = label!==undefined ? inline(braces(label)) : esc(target.replace(/^:/,''));
    if(/^https?:\/\//.test(target)) return `<a href="${esc(target)}" target="_blank" rel="noopener">${text} ↗</a>`;
    let [t,anchor] = target.replace(/^:/,'').split('#');
    if(!t && anchor) return `<a href="#" data-to="${esc(anchor)}">${text}</a>`;
    if(t.startsWith('/')) t=pageTitle+t;
    else if(t.startsWith('../')) t=pageTitle.split('/').slice(0,-1).join('/') || t.slice(3);
    return `<a class="${docs[t]||t.startsWith('분류:')?'':'new'}" href="#w/${encodeURIComponent(t)}" ${anchor?`data-anchor="${esc(anchor)}"`:''}>${text}</a>`;
  }
  function inline(s){
    s=s.replace(/\[math\((.*?)\)\]|<math>(.*?)<\/math>/g, (_,a,b)=>keep(`<span data-tex="${esc(a??b)}">${esc(a??b)}</span>`));
    s=s.replace(/\\(.)/g, (_,c)=>keep(esc(c)));
    s=s.replace(/\[\[([^\[\]|]+)(?:\|((?:\[\[[^\]]*\]\]|[^\]])*))?\]\]/g, (_,t,l)=>keep(link(t,l)));
    // 외부 링크: [https://example.com 표시 문구]
    s=s.replace(/\[(https?:\/\/[^\s\]<>]+)(?:\s+([^\]]+))?\]/g, (_,url,label)=>keep(`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${label ? esc(label) : esc(url)} ↗</a>`));
    // 인라인 코드: `코드`
    s=s.replace(/`([^`\n]+)`/g, (_,code)=>keep(`<code>${esc(code)}</code>`));
    s=s.replace(/\[\*([^\s\]]*)(?:\s((?:\[[^\[\]]*\]|[^\[\]])*))?\]/g, (_,name,body)=>{
      let f = name && ctx.notes.find(x=>x.name===name), ref='';
      if(!f){ const n=ctx.notes.length+1; f={n,name,label:esc(name||n),html:inline(body||'')}; ctx.notes.push(f); ref=`id="rf${f.n}"`; }
      return keep(`<sup><a href="#" ${ref} data-to="fn${f.n}" title="${esc((body||'').replace(/\u0001\d+\u0001|'''?/g,''))}">[${f.label}]</a></sup>`);
    });
    return esc(s)
      .replace(/\[br\]/gi,'<br>').replace(/\[clearfix\]/gi,'<div style="clear:both"></div>')
      .replace(/\[(?:date|datetime)\]/gi, ()=>new Date().toLocaleString('ko-KR'))
      .replace(/\[(age|dday)\((\d{4}-\d\d-\d\d)\)\]/gi, (_,k,d)=>{
        const a=new Date(d), n=new Date();
        if(k.toLowerCase()=='age') return n.getFullYear()-a.getFullYear()-(n < new Date(n.getFullYear(),a.getMonth(),a.getDate()));
        const x=Math.floor((n-a)/864e5); return (x>0?'+':'')+x; })
      .replace(/\[pagecount[^\]]*\]/gi, ()=>Object.keys(docs).length)
      .replace(/\[anchor\((.*?)\)\]/g,'<span id="$1"></span>')
      .replace(/\[ruby\((.*?)\)\]/g, (_,a)=>{ const [t,...r]=a.split(','), o=opts(r); return `<ruby>${t}<rp>(</rp><rt style="color:${color(o.color||'')}">${o.ruby||''}</rt><rp>)</rp></ruby>`; })
      .replace(/\[(youtube|nicovideo|vimeo|kakaotv|navertv)\(([\w-]+)([^)]*)\)\]/g, (_,k,id,r)=>{ const o=opts(r.split(',')); return `<iframe src="${VIDEO[k]+id}" width="${parseInt(o.width)||640}" height="${parseInt(o.height)||360}" allowfullscreen></iframe>`; })
      .replace(/\[(?:목차|tableofcontents)\]/g,'\u0002')
      .replace(/\[(?:각주|footnote)\]/g, ()=>footnotes())
      .replace(/'''(.+?)'''/g,'<b>$1</b>').replace(/''(.+?)''/g,'<i>$1</i>')
      .replace(/~~(.+?)~~|--(.+?)--/g, (_,a,b)=>`<del>${a??b}</del>`)
      .replace(/__(.+?)__/g,'<u>$1</u>')
      .replace(/\^\^(.+?)\^\^/g,'<sup>$1</sup>').replace(/,,(.+?),,/g,'<sub>$1</sub>');
  }
  function footnotes(){
    const list=ctx.notes.slice(ctx.shown); ctx.shown=ctx.notes.length;
    return list.map(f=>`<div id="fn${f.n}"><a href="#" data-to="rf${f.n}">[${f.label}]</a> ${f.html}</div>`).join('');
  }
  // 표 안의 중첩된 {{{ ... }}} 블록을 보호하면서 최상위 ||만 구분자로 처리한다.
  function splitTableCells(row){
    const body=row.trim().replace(/^\|\|/, '').replace(/\|\|$/, '');
    const cells=[]; let start=0, depth=0, i=0;
    while(i<body.length){
      if(body[i]==='\\'){ i+=2; continue; }
      if(body.startsWith('{{{',i)){ depth++; i+=3; continue; }
      if(body.startsWith('}}}',i)){ if(depth>0) depth--; i+=3; continue; }
      if(depth===0 && body.startsWith('||',i)){ cells.push(body.slice(start,i)); i+=2; start=i; continue; }
      i++;
    }
    cells.push(body.slice(start));
    return cells;
  }
  function table(rows, caption){
    let tcss='border-collapse:collapse;', wrap='', side='', keepAll=false;
    const cols={}, busy=[];
    // 첫 셀 앞쪽의 표 전역 옵션은 셀 내용이 아니라 table 속성으로 처리한다.
    if(rows.length){
      rows[0]=rows[0].replace(/^(\s*\|\|)(<table(?:align|width|height|bgcolor|color|bordercolor|borderwidth|borderstyle|bordercollapse|cellpadding|cellspacing)\s*=\s*[^<>]+>|<keepall>)+/i,(prefix)=>{
        const tags=prefix.slice(prefix.indexOf('||')+2).match(/<[^<>]+>/g)||[];
        for(const tag of tags){
          const m=tag.slice(1,-1).trim().match(/^(table)?(align|width|height|bgcolor|color|bordercolor|borderwidth|borderstyle|bordercollapse|cellpadding|cellspacing)\s*=\s*(.+)$/i);
          if(/^keepall$/i.test(tag.slice(1,-1).trim())){ keepAll=true; continue; }
          if(!m) continue;
          const [,scope,prop,value]=m, v=value.trim();
          if(prop==='align'){
            if(v==='center') wrap='margin-left:auto;margin-right:auto;';
            else if(v==='right') side='right';
            else if(v==='left') wrap='margin-left:0;margin-right:auto;';
          } else if(prop==='bgcolor') tcss+=/gradient\(/i.test(v)?`background:${safeStyle(v)};`:`background:${color(v)};`;
          else if(prop==='color') tcss+=`color:${color(v)};`;
          else if(prop==='bordercolor') tcss+=`--wiki-border-color:${color(v)};`;
          else if(prop==='borderwidth') tcss+=`border-width:${size(v)};`;
          else if(prop==='borderstyle') tcss+=`border-style:${/^(none|solid|dashed|dotted|double)$/i.test(v)?v:'solid'};`;
          else if(prop==='bordercollapse') tcss+=`border-collapse:${/^(collapse|separate)$/i.test(v)?v:'collapse'};`;
          else if(prop==='cellpadding') tcss+=`--wiki-cell-padding:${size(v)};`;
          else if(prop==='cellspacing') tcss+=`border-spacing:${size(v)};`;
          else tcss+=`${prop}:${size(v)};`;
        }
        return '||';
      });
    }
    const body=rows.map(r=>{
      let span=1, at=0, rcss='';
      const held=busy.map(n=>n>0); busy.forEach((n,i)=>{ if(n>0) busy[i]--; });
      const cells=splitTableCells(r).map(c=>{
        if(c===''){span++; return null}
        let cs=span, rs=1, css='', m, al='', header=false; span=1;
        while(m=c.match(/^<([^<>]*)>/)){
          const o=m[1].trim().replace(/^table /,'table'); let k;
          if(k=o.match(/^-(\d+)$/)) cs=+k[1];
          else if(k=o.match(/^([\^v]?)\|(\d+)$/)){ rs=+k[2]; if(k[1]) css+=`vertical-align:${k[1]=='^'?'top':'bottom'};`; }
          else if(k=o.match(/^colspan\s*=\s*(\d+)$/i)) cs=Math.max(1,+k[1]);
          else if(k=o.match(/^rowspan\s*=\s*(\d+)$/i)) rs=Math.max(1,+k[1]);
          else if(/^(th|header)$/i.test(o)) header=true;
          else if(o==':') al='center'; else if(o=='(') al='left'; else if(o==')') al='right';
          else if(o=='nopad') css+='padding:0;';
          else if(/^keepall$/i.test(o)) keepAll=true;
          else if(/^#\w+(,#\w+)?$/.test(o)) css+=`background:${color(o)};`;
          else if(k=o.match(/^(table|row|col)?(bgcolor|color|width|height|align|bordercolor|borderwidth|borderstyle|bordercollapse|cellpadding|cellspacing)\s*=\s*(.+)$/)){
            const [,scope,p,v]=k;
            const rule = p=='bgcolor' && /gradient\(/.test(v) ? `background:${safeStyle(v)};` : p=='bgcolor' ? `background:${color(v)};` : p=='color' ? `color:${color(v)};` : p=='bordercolor' ? `--wiki-border-color:${color(v)};` : p=='borderwidth' ? `border-width:${size(v)};` : p=='borderstyle' ? `border-style:${/^(none|solid|dashed|dotted|double)$/i.test(v)?v:'solid'};` : p=='bordercollapse' ? `border-collapse:${/^(collapse|separate)$/i.test(v)?v:'collapse'};` : p=='cellpadding' ? `padding:${size(v)};` : p=='cellspacing' ? `border-spacing:${size(v)};` : p=='align' ? '' : `${p}:${size(v)};`;
            if(scope=='table'){ if(p=='align'){ if(v=='center') wrap='margin:auto'; if(v=='right') side='right'; } else tcss+=rule; }
            else if(scope=='row') rcss+=rule; else if(scope=='col') cols[at]=(cols[at]||'')+rule; else css+=rule;
          } else break;
          c=c.slice(m[0].length);
        }
        al ||= /^ [\s\S]* $/.test(c) ? 'center' : c.startsWith(' ') ? 'right' : '';
        while(held[at]) at++;
        const own=(cols[at]||'')+css+(al?`text-align:${al};`:''); for(let k=at;k<at+cs && rs>1;k++) busy[k]=rs-1;
        at+=cs;
        const t=c.trim();
        return {cs,rs,own,header,html: t.includes('\n') || /^(\* |>)/.test(t) ? blocks(t) : inline(t)};
      }).filter(Boolean);
      return `<tr style="${rcss}">${cells.map(c=>`<${c.header?'th':'td'} colspan="${c.cs}" rowspan="${c.rs}" style="${c.own}">${c.html}</${c.header?'th':'td'}>`).join('')}</tr>`;
    }).join('');
    const cellCss=`.tw table{border-spacing:0}.tw td,.tw th{padding:var(--wiki-cell-padding,0.35em 0.55em);vertical-align:middle;border:1px solid var(--wiki-border-color,currentColor)}`;
    return `<div class="tw ${side}${keepAll?' keepall':''}" style="${wrap}"><style>${cellCss}</style><table style="${tcss}${keepAll?'white-space:nowrap;':''}">${caption?`<caption>${inline(caption)}</caption>`:''}${body}</table></div>`;
  }
  const LIST=/^(\s+)(\*|[1aAiI]\.)(#\d+)?\s?(.*)$/;
  function blocks(s){
    const L=s.split('\n'); let out='', m;
    for(let i=0;i<L.length;i++){
      let l=L[i], caption='';
      if(l.startsWith('##')) continue;
      if(m=l.match(/^\|([^|]+)\|\|?(.*\|\|.*)$/)){ caption=m[1]; l=L[i]='||'+m[2]; }
      if(m=l.match(/^(={1,6})(#?)\s(.*)\s\2\1\s*$/)){
        const lv=m[1].length, st=ctx.level;
        while(st.length && st.at(-1).lv>lv) st.pop();
        if(st.at(-1)?.lv===lv) st.at(-1).n++; else st.push({lv,n:1});
        const num=st.map(x=>x.n).join('.'), html=inline(m[3]), tag='h'+Math.max(lv,2);
        ctx.heads.push({num,html,depth:st.length-1});
        out+=`<${tag} id="s-${num}" data-fold="${m[2]?1:''}" data-lv="${lv}"><a href="#" data-to="toc">${num}.</a> ${html}</${tag}>`;
      } else if(l.startsWith('||')){
        const rows=[]; let r='', braceDepth=0;
        // 한 행 안의 위키/접기/중첩 표 블록은 braceDepth로 보호한다.
        while(i<L.length){
          const line=L[i];
          r += (r ? '\n' : '') + line;
          for(let j=0;j<line.length;){
            if(line[j]==='\\'){ j+=2; continue; }
            if(line.startsWith('{{{',j)){ braceDepth++; j+=3; continue; }
            if(line.startsWith('}}}',j)){ if(braceDepth>0) braceDepth--; j+=3; continue; }
            j++;
          }
          i++;
          if(braceDepth===0 && line.trimEnd().endsWith('||')){ rows.push(r); r=''; if(i>=L.length || !L[i].startsWith('||')) break; }
          else if(i>=L.length){ if(r.trim()) rows.push(r); r=''; break; }
        }
        i--; out+=table(rows,caption);
      } else if(l.startsWith('>')){
        const q=[]; while(i<L.length && L[i].startsWith('>')) q.push(L[i++].replace(/^> ?/,''));
        i--; out+=`<blockquote>${blocks(q.join('\n'))}</blockquote>`;
      } else if(LIST.test(l)){
        const open=[];
        for(; i<L.length && (m=L[i].match(LIST)); i++){
          const [,sp,mark,start,text]=m, depth=sp.length, tag=mark=='*'?'ul':'ol';
          while(open.length && open.at(-1).depth>depth) out+=`</li></${open.pop().tag}>`;
          if(open.at(-1)?.depth===depth) out+='</li>';
          else { out+=`<${tag}${tag=='ol'?` type="${mark[0]}" start="${start?start.slice(1):1}"`:''}>`; open.push({depth,tag}); }
          out+=`<li>${inline(text)}`;
        }
        i--; while(open.length) out+=`</li></${open.pop().tag}>`;
      } else if(/^-{4,9}$/.test(l)) out+='<hr>';
      else if(/^\s/.test(l) && l.trim()){
        const q=[]; while(i<L.length && /^\s/.test(L[i]) && !LIST.test(L[i])) q.push(L[i++].slice(1));
        i--; out+=`<div class="indent">${blocks(q.join('\n'))}</div>`;
      } else out+= l ? `<div>${inline(l)}</div>` : '<br>';
    }
    return out;
  }
  let html=sub(include(src.replace(/\r/g,'').replace(/[\u0001\u0002]/g,''),0))+footnotes();
  const toc=`<nav class="toc" id="toc">목차${ctx.heads.map(h=>`<div style="margin-left:${h.depth}em"><a href="#" data-to="s-${h.num}">${h.num}.</a> ${h.html}</div>`).join('')}</nav>`;
  html=html.split('\u0002').join(toc);
  for(let n=0;n<10 && html.includes('\u0001');n++) html=html.replace(/\u0001(\d+)\u0001/g,(_,i)=>ctx.stash[i]);
  if(ctx.cats.length) html=`<div class="cats">분류: ${ctx.cats.map(c=>`<a href="#w/${encodeURIComponent('분류:'+c)}">${esc(c)}</a>`).join(' | ')}</div>`+html;
  return html;
}
