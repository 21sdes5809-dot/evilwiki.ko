/* 나무마크 파서. 전역 docs, esc, pageTitle 사용 */
const safeStyle = s => /url|expression|position|@|\\|&#/i.test(s) ? '' : esc(s);
const color1 = c => /^#([0-9a-f]{3}){1,2}$/i.test(c) ? c : c.replace(/[^a-z]/gi,'');
const color = c => { const [a,b] = c.split(',').map(x=>color1(x.trim())); return b ? `light-dark(${a},${b})` : a; };
const size = v => /^\d+(\.\d+)?(px|%|em)?$/.test(v) ? (/\d$/.test(v) ? v+'px' : v) : '';
const opts = a => Object.fromEntries(a.map(p=>p.split('=')).filter(p=>p[1]!==undefined).map(([k,...v])=>[k.trim(),v.join('=').trim()]));
const VIDEO = {youtube:'https://www.youtube.com/embed/', nicovideo:'https://embed.nicovideo.jp/watch/', vimeo:'https://player.vimeo.com/video/', kakaotv:'https://tv.kakao.com/embed/player/cliplink/', navertv:'https://tv.naver.com/embed/'};

const lum = c => { const h=c.length<6 ? [...c.slice(1)].map(x=>x+x) : c.slice(1).match(/../g);
  const [r,g,b]=h.map(x=>{ const v=parseInt(x,16)/255; return v<=.03928 ? v/12.92 : ((v+.055)/1.055)**2.4; }); return .2126*r+.7152*g+.0722*b; };
const contrast = (a,b) => (Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
function readable(css){
  const last = re => [...css.matchAll(re)].pop()?.[1];
  const pair = v => v ? (v.match(/#(?:[0-9a-f]{6}|[0-9a-f]{3})(?![0-9a-f])/gi) || []) : [];
  const bg=pair(last(/(?:^|;)background:([^;]+)/g)), fg=pair(last(/(?:^|;)color:([^;]+)/g));
  if(!bg.length) return '';
  const out=[0,1].map(m=>{ const b=bg[m]||bg[0], f=fg[m]||fg[0]||['#231b2b','#e8e2ee'][m];
    return contrast(b,f)>=2.3 ? f : lum(b)>.18 ? '#000' : '#fff'; });
  const v=(n,light,dark)=>`--${n}:light-dark(${[0,1].map(m=>lum(bg[m]||bg[0])>.18?light:dark).join(',')});`;
  return `color:light-dark(${out[0]},${out[1]});`+v('link','#4b1f73','#dcc0fa')+v('red','#8f1d16','#ffb4ab');
}
/* 클래스 이름에는 u- 를 붙여 위키 화면의 클래스와 섞이지 않게 함 */
const userClass = c => c.split(/\s+/).filter(x=>/^[\w가-힣-]+$/.test(x)).map(x=>'u-'+x).join(' ');
function scopeCss(css, scope){
  css=css.replace(/\/\*[\s\S]*?\*\//g,'');
  if(/url\s*\(|image-set|expression|behavior|@|\\|</i.test(css)) return '';
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([,sel,body])=>{
    const s=sel.split(',').map(x=>x.trim()).filter(Boolean).map(x=>scope+' '+x.replace(/\.([\w가-힣-]+)/g,'.u-$1')).join(',');
    const b=body.split(';').filter(d=>!/position\s*:\s*(fixed|sticky)|z-index/i.test(d)).join(';');
    return s ? s+'{'+b+'}' : '';
  }).join('');
}
// onclick="add-class,대상,클래스;remove-class,대상,클래스"
if(typeof document!=='undefined' && document.addEventListener) document.addEventListener('click', e=>{
  const el=e.target.closest?.('[data-click]'); if(!el || e.target.closest('a[href]')) return;
  const root=el.closest('.wk'); if(!root) return;
  for(const act of el.dataset.click.split(';')){
    const [op,target,cls]=act.split(',').map(x=>(x||'').trim());
    const fn={'add-class':'add','remove-class':'remove','toggle-class':'toggle'}[op];
    const t=userClass(target||'').split(' ')[0], c=userClass(cls||'').split(' ')[0];
    if(fn && t && c) root.querySelectorAll('.'+t).forEach(n=>n.classList[fn](c));
  }
});
let renderCount = 0;
function render(src){
  const scope = 'wk-'+(++renderCount);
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
        while(j<s.length && d){ if(s[j]==='\\'){j+=2} else if(s.startsWith('{{{',j)){d++;j+=3} else if(s.startsWith('}}}',j)){d--;j+=3} else j++; }
        if(!d){ out+=keep(brace(s.slice(i+3,j-3))); i=j; continue; }
      }
      out+=s[i++];
    }
    return out;
  }
  const sub = s => blocks(braces(s));
  let cls_css='';
  function brace(b){
    let m;
    if(m=b.match(/^#!style\s([\s\S]*)$/)) return `<style>${scopeCss(m[1],'.'+scope)}</style>`;
    if(m=b.match(/^#!wiki([^\n]*)\n?([\s\S]*)$/)){
      const head=m[1], attr = n => head.match(new RegExp('(?:^|\\s)'+n+'=(["\'])(.*?)\\1'))?.[2] || '';
      const style=safeStyle(attr('style')), dark=safeStyle(attr('dark-style')), click=attr('onclick');
      const tag=['a','span','div'].includes(attr('tag')) ? attr('tag') : 'div';
      let cls=userClass(attr('class')), css='';
      if(dark){ const d='d'+Math.random().toString(36).slice(2,8); cls+=' '+d;
        const rule=dark.replace(/&quot;/g,"'").replace(/[{}<>]/g,'').split(';').filter(x=>x.includes(':')).map(x=>x+' !important').join(';');
        css=`<style>@media(prefers-color-scheme:dark){.${d}{${rule}}}</style>`; }
      return `${css}<${tag} class="${cls.trim()}" style="${click?'cursor:pointer;':''}${style}"${click?` data-click="${esc(click)}"`:''}>${sub(m[2])}</${tag}>`;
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
      const name=target.slice(3), url=(docs[target]?.text||'').trim();
      if(!/^https:\/\/\S+$/.test(url)) return `<a class="new" href="#upload/${encodeURIComponent(name)}">${esc(target)}</a>`;
      const o=opts((label||'').split('&')), al={left:'float:left',right:'float:right',center:'display:block;margin:auto'}[o.align]||'';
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
  function table(rows, caption){
    let tcss='', wrap='', side=''; const cols={}, busy=[], keepCols={}; let keepAll=false;
    const body=rows.map(r=>{
      let span=1, at=0, rcss='', rowKeep=false;
      const held=busy.map(n=>n>0); busy.forEach((n,i)=>{ if(n>0) busy[i]--; });
      const cells=r.trim().slice(2,-2).split('||').map(c=>{
        if(c===''){span++; return null}
        let cs=span, rs=1, css='', m, al='', keepCell=false, keepCol=false; span=1;
        while(m=c.match(/^<([^<>]*)>/)){
          const o=m[1].trim().replace(/^table /,'table'); let k;
          if(k=o.match(/^-(\d+)$/)) cs=+k[1];
          else if(k=o.match(/^([\^v]?)\|(\d+)$/)){ rs=+k[2]; if(k[1]) css+=`vertical-align:${k[1]=='^'?'top':'bottom'};`; }
          else if(o==':') al='center'; else if(o=='(') al='left'; else if(o==')') al='right';
          else if(o=='nopad') css+='padding:0;';
          else if(/^keepall$/i.test(o)) keepCell=true;
          else if(/^rowkeepall$/i.test(o)) rowKeep=true;
          else if(/^colkeepall$/i.test(o)) keepCol=true;
          else if(/^tablekeepall$/i.test(o)) keepAll=true;
          else if(/^(table ?class|sortable|thead)\b/i.test(o)){}
          else if(k=o.match(/^rowtextalign\s*=\s*(left|center|right)$/i)) rcss+=`text-align:${k[1]};`;
          else if(/^#\w+(,#\w+)?$/.test(o)) css+=`background:${color(o)};`;
          else if(k=o.match(/^(table|row|col)?(bgcolor|color|width|height|align|bordercolor)\s*=\s*(.+)$/)){
            const [,scope,p,v]=k;
            const rule = p=='bgcolor' && /gradient\(/.test(v) ? `background:${safeStyle(v)};` : p=='bgcolor' ? `background:${color(v)};` : p=='color' ? `color:${color(v)};` : p=='bordercolor' ? `border:2px solid ${color(v)};` : p=='align' ? '' : `${p}:${size(v)};`;
            if(scope=='table'){ if(p=='align'){ if(v=='center') wrap='margin:auto'; if(v=='right') side='right'; } else tcss+=rule; }
            else if(scope=='row') rcss+=rule; else if(scope=='col') cols[at]=(cols[at]||'')+rule; else css+=rule;
          } else break;
          c=c.slice(m[0].length);
        }
        al ||= /^ [\s\S]* $/.test(c) ? 'center' : c.startsWith(' ') ? 'right' : '';
        while(held[at]) at++;
        const own=(cols[at]||'')+css+(al?`text-align:${al};`:''); for(let k=at;k<at+cs && rs>1;k++) busy[k]=rs-1;
        if(keepCol) keepCols[at]=1;
        const keep_=keepCell||rowKeep||keepCols[at];
        at+=cs;
        const t=c.trim();
        return {cs,rs,rcss,own:own+(keep_?'word-break:keep-all;':''),html: t.includes('\n') || /^(\* |>)/.test(t) ? blocks(t) : inline(t)};
      }).filter(Boolean);
      return `<tr style="${rcss}">${cells.map(c=>`<td colspan="${c.cs}" rowspan="${c.rs}" style="${c.own}${readable(tcss+c.rcss+c.own)}">${c.html}</td>`).join('')}</tr>`;
    }).join('');
    return `<div class="tw ${side}"><table style="${wrap};${tcss}${keepAll?'word-break:keep-all;':''}">${caption?`<caption>${inline(caption)}</caption>`:''}${body}</table></div>`;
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
        const rows=[];
        while(i<L.length && L[i].startsWith('||')){
          let r=L[i];
          while(!(r.trimEnd().endsWith('||') && r.trim().length>3) && i+1<L.length) r+='\n'+L[++i];
          rows.push(r); i++;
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
  return `<div class="wk ${scope}"><style>.${scope} .u-code{display:inline;font-family:monospace;background:var(--bg);padding:0 4px}</style>${html}</div>`;
}
