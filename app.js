/* ATP ENGINE app */
(function(){
"use strict";
var D = window.ATP_DATA;
var LS_KEY = "atp-engine-v1";

var state = {
  tab:"circuit",
  phase:"glycolysis",
  resolution:"standard",
  fuel:"glucose",
  preset:"rest",
  anim: !(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches),
  fuelMix:35, load:15,
  metaphor:"plain", course:{index:0, done:false},
  cofactors:{Mg:true,B1:true,B2:true,B3:true,B5:true,Fe:true,CoQ10:true,aLA:true},
  quiz:{index:0, answers:[], finished:false, best:null, plays:0}
};
try{
  var saved = JSON.parse(localStorage.getItem(LS_KEY) || "null");
  if(saved){
    if(saved.resolution) state.resolution = saved.resolution;
    if(saved.fuel) state.fuel = saved.fuel;
    if(saved.preset) state.preset = saved.preset;
    if(saved.phase) state.phase = saved.phase;
    if(typeof saved.anim === "boolean") state.anim = saved.anim;
    if(typeof saved.fuelMix === "number") state.fuelMix = saved.fuelMix;
    if(typeof saved.load === "number") state.load = saved.load;
    if(saved.cofactors) for(var k in state.cofactors) if(k in saved.cofactors) state.cofactors[k] = !!saved.cofactors[k];
    if(saved.quiz) state.quiz = Object.assign(state.quiz, saved.quiz);
    if(saved.metaphor && ["plain","power","factory","wheel"].indexOf(saved.metaphor)>=0) state.metaphor = saved.metaphor;
    if(saved.course) state.course = Object.assign(state.course, saved.course);
  }
}catch(e){}
function save(){
  try{ localStorage.setItem(LS_KEY, JSON.stringify({
    resolution:state.resolution, fuel:state.fuel, preset:state.preset,
    phase:state.phase, cofactors:state.cofactors, quiz:state.quiz,
    anim:state.anim, fuelMix:state.fuelMix, load:state.load,
    metaphor:state.metaphor, course:state.course
  })); }catch(e){}
}

function $(id){ return document.getElementById(id); }
function esc(s){ return String(s).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];}); }
function cofactorById(id){ return D.cofactors.filter(function(c){return c.id===id;})[0]; }
function stepById(id){ return D.steps.filter(function(s){return s.id===id;})[0]; }
function phaseById(id){ return D.phases.filter(function(p){return p.id===id;})[0]; }
function stepsOf(phase){ return D.steps.filter(function(s){return s.phase===phase;}); }
function isOff(id){ return id in state.cofactors && !state.cofactors[id]; }
function stepBottleneck(step){ return step.cofactors.some(isOff); }

/* ---------- Simulation ---------- */
function stepCapacity(step){
  var off = step.cofactors.filter(isOff);
  if(!off.length) return 1;
  return Math.pow(0.22, off.length);
}
function phaseCapacity(phase){
  return Math.min.apply(null, stepsOf(phase).map(stepCapacity));
}
function simulate(){
  var glyCap = phaseCapacity("glycolysis");
  var pdhCap = phaseCapacity("pdh");
  var tcaCap = phaseCapacity("tca");
  /* ETC: complex II is partial, others critical */
  var etcSteps = stepsOf("etc");
  var etcCap = 1;
  etcSteps.forEach(function(s){
    var c = stepCapacity(s);
    if(s.id==="e2") c = 1 - (1-c)*0.35;
    etcCap = Math.min(etcCap, c);
  });
  var glyFlux = glyCap;
  var pdhFlux = Math.min(glyFlux, pdhCap);
  var tcaFluxRaw = Math.min(pdhFlux, tcaCap);
  var feedback = 0.3 + 0.7*etcCap; /* ETC stall backs up TCA/PDH */
  var tcaFlux = tcaFluxRaw * feedback;
  var pdhEff = pdhFlux * (0.45 + 0.55*etcCap);
  /* Maximum 32 assumes malate-aspartate shuttle for cytosolic NADH.
     With glycerol-phosphate shuttle the textbook total is about 30. */
  var atp = 2*glyFlux
          + 5*Math.min(glyFlux, etcCap)      /* cytosolic NADH: 2 x 2.5 */
          + 5*Math.min(pdhEff, etcCap)       /* PDH NADH: 2 x 2.5 */
          + 2*tcaFlux                        /* GTP/ATP: 2 turns */
          + 15*Math.min(tcaFlux, etcCap)     /* TCA NADH: 6 x 2.5 */
          + 3*Math.min(tcaFlux, etcCap);     /* FADH2-equivalent: 2 x 1.5 */
  atp = Math.max(0, Math.min(32, atp));
  var lactate = 5 + Math.max(0, glyFlux - pdhFlux)*85 + (1-etcCap)*32*glyFlux;
  if(glyFlux < 0.4) lactate = Math.min(lactate, 30);
  lactate = Math.max(0, Math.min(100, lactate));
  var ros = 8 + (1-etcCap)*62;
  if(isOff("CoQ10")) ros += 14;
  if(isOff("Fe")) ros += 10;
  if(isOff("B2")) ros += 6;
  ros = Math.max(0, Math.min(100, ros));
  return {atp:atp, eff:atp/32*100, lactate:lactate, ros:ros,
          glyFlux:glyFlux, pdhFlux:pdhFlux, tcaFlux:tcaFlux, etcCap:etcCap};
}
function riskLabel(v){ return v<30 ? "低" : v<60 ? "中" : "高"; }

var lastSim = null;
function renderMeter(){
  var sim = simulate();
  lastSim = sim;
  $("meterAtp").textContent = String(Math.round(sim.atp));
  var eff = $("meterEff");
  eff.textContent = Math.round(sim.eff) + "%";
  eff.classList.toggle("warn", sim.eff < 70);
  var lit = Math.round(sim.eff/100*20);
  var html = "";
  for(var i=0;i<20;i++){
    var cls = i<lit ? (sim.eff<70 ? "on hot" : "on") : "";
    html += '<i class="'+cls+'"></i>';
  }
  $("segmentBar").innerHTML = html;
  [["lactateFill","lactateValue",sim.lactate],["rosFill","rosValue",sim.ros]].forEach(function(r){
    var fill = $(r[0]), val = $(r[1]);
    fill.style.width = Math.round(r[2]) + "%";
    fill.classList.toggle("warn", r[2] >= 60);
    val.textContent = riskLabel(r[2]);
    val.classList.toggle("warn", r[2] >= 60);
  });
  var offIds = Object.keys(state.cofactors).filter(function(id){ return !state.cofactors[id]; });
  var status = $("meterStatus");
  if(status){
    if(offIds.length){
      var names = offIds.map(function(id){ return cofactorById(id).symbol; }).join(" / ");
      status.innerHTML = '<span class="status-dot" aria-hidden="true"></span>ボトルネック発生中：<strong>'+esc(names)+'</strong> が切（下の補因子スイッチで戻せます）';
      status.classList.add("warn");
    } else {
      status.innerHTML = '<span class="status-dot ok" aria-hidden="true"></span>全補因子が入 ／ 詰まりなし';
      status.classList.remove("warn");
    }
  }
  return sim;
}

/* ---------- Circuit diagram ---------- */
function nodeLabel(step){
  if(state.resolution==="simple"){
    if(step.label) return {main:step.label, sub:""};
    return {main:step.product, sub:""};
  }
  if(step.label) return {main:step.label, sub:step.substrate+" → "+step.product};
  return {main:step.substrate+" → "+step.product, sub:""};
}
function wrapText(text, max){
  /* split long Japanese/arrow labels into up to 2 lines */
  if(text.length <= max) return [text];
  var arrow = text.indexOf("→");
  if(arrow > 0) return [text.slice(0,arrow+1), text.slice(arrow+1).trim()];
  var mid = Math.ceil(text.length/2);
  return [text.slice(0,mid), text.slice(mid)];
}
function nodeText(step, x, y, anchor){
  var lab = nodeLabel(step);
  var lines = wrapText(lab.main, 13);
  var out = "";
  var startY = y - (lines.length-1)*8 + (state.resolution==="detail" ? -8 : 0);
  lines.forEach(function(line,i){
    out += '<text class="n-main" x="'+x+'" y="'+(startY+i*16)+'" text-anchor="'+anchor+'" dominant-baseline="middle">'+esc(line)+'</text>';
  });
  var subY = startY + lines.length*16;
  if(state.resolution==="detail"){
    out += '<text class="n-sub" x="'+x+'" y="'+subY+'" text-anchor="'+anchor+'" dominant-baseline="middle">'+esc(step.enzyme.length>18?step.enzyme.slice(0,18)+"…":step.enzyme)+'</text>';
    out += '<text class="n-energy" x="'+x+'" y="'+(subY+15)+'" text-anchor="'+anchor+'" dominant-baseline="middle">'+esc(step.energy)+'</text>';
  } else if(state.resolution==="standard" && step.cofactors.length){
    var syms = step.cofactors.map(function(id){return cofactorById(id).symbol;}).join(" · ");
    out += '<text class="n-energy" x="'+x+'" y="'+subY+'" text-anchor="'+anchor+'" dominant-baseline="middle">'+esc(syms)+'</text>';
  } else if(state.resolution==="simple"){
    out += '<text class="n-energy" x="'+x+'" y="'+subY+'" text-anchor="'+anchor+'" dominant-baseline="middle">'+esc(step.energy)+'</text>';
  }
  return out;
}
function arrowV(x, y1, y2, bottleneck){
  var cls = bottleneck ? " bottleneck" : "";
  return '<line class="arrow'+cls+'" x1="'+x+'" y1="'+y1+'" x2="'+x+'" y2="'+(y2-7)+'"/>' +
         '<path class="arrow-head'+cls+'" d="M'+(x-5)+' '+(y2-8)+' L'+(x+5)+' '+(y2-8)+' L'+x+' '+y2+' Z"/>';
}
function linearDiagram(steps, opts){
  opts = opts || {};
  var W = 360, nodeW = 304, nodeH = state.resolution==="detail" ? 72 : 62, gap = 24;
  var H = steps.length*(nodeH+gap) - gap + 16;
  var x = (W-nodeW)/2;
  var out = '<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="回路図">';
  var animHtml = "";
  if(opts.membrane){
    out += '<rect class="membrane" x="8" y="4" width="'+(W-16)+'" height="'+(H-8)+'" rx="8"/>';
    out += '<text class="center-label" x="'+(W-16)+'" y="20" text-anchor="end">内膜</text>';
  }
  if(opts.membrane){
    var cy0 = 8 + nodeH/2, cy5 = 8 + 5*(nodeH+gap) + nodeH/2;
    out += '<path class="flow-rail" d="M338 '+cy0+' L338 '+cy5+'"/>';
    [0,3,5].forEach(function(idx){
      var cy = 8 + idx*(nodeH+gap) + nodeH/2;
      out += '<path class="flow-rail" d="M30 '+cy+' L16 '+cy+' L16 18"/>';
    });
    out += '<text class="flow-label" x="16" y="13" text-anchor="middle">H⁺</text>';
    out += '<text class="flow-label" x="338" y="'+(cy5+26)+'" text-anchor="middle">e⁻</text>';
  }
  steps.forEach(function(step,i){
    var y = 8 + i*(nodeH+gap);
    if(i>0) out += arrowV(W/2, y-gap+2, y, stepBottleneck(step) || stepBottleneck(steps[i-1]));
    var bn = stepBottleneck(step);
    out += '<g class="node'+(bn?" bottleneck":"")+'" data-step="'+step.id+'" tabindex="0" role="button" aria-label="'+esc(step.substrate+"から"+step.product)+'">';
    out += '<rect x="'+x+'" y="'+y+'" width="'+nodeW+'" height="'+nodeH+'" rx="6"/>';
    out += '<text class="n-num" x="'+(x+10)+'" y="'+(y+15)+'">'+esc((step.label? "電子伝達 " : "ステップ ") + step.num)+'</text>';
    if(bn) out += '<text class="n-num" x="'+(x+nodeW-10)+'" y="'+(y+15)+'" text-anchor="end" style="fill:#FF5500">▲ 詰まり</text>';
    out += nodeText(step, W/2, y+nodeH/2+6, "middle");
    out += '</g>';
    if(bn){
      var pcx = opts.membrane ? 338 : W/2;
      var pcy = i>0 ? y-13 : y+nodeH/2;
      animHtml += '<circle class="warn-pulse" cx="'+pcx+'" cy="'+pcy+'" r="9"/>';
    }
  });
  if(opts.membrane){
    var ecy0 = 8 + nodeH/2, ecy5 = 8 + 5*(nodeH+gap) + nodeH/2, vcy = 8 + 6*(nodeH+gap) + nodeH/2;
    animHtml += '<path id="etcFlowPath" d="M338 '+ecy0+' L338 '+ecy5+'" fill="none" stroke="none"/>';
    for(var d=0;d<5;d++) animHtml += '<circle class="flow-dot electron" data-path="etcFlowPath" data-kind="etc" data-offset="'+(d/5)+'" cx="338" cy="'+ecy0+'" r="4"/>';
    [0,3,5].forEach(function(idx){
      var cy = 8 + idx*(nodeH+gap) + nodeH/2;
      animHtml += '<path id="protonPath'+idx+'" d="M30 '+cy+' L16 '+cy+' L16 18" fill="none" stroke="none"/>';
      for(var p=0;p<2;p++) animHtml += '<circle class="flow-dot proton" data-path="protonPath'+idx+'" data-kind="proton" data-offset="'+(p/2)+'" cx="30" cy="'+cy+'" r="3.4"/>';
    });
    animHtml += '<g class="rotor" id="etcRotor" data-cx="330" data-cy="'+vcy+'">' +
      '<circle cx="330" cy="'+vcy+'" r="16"/>' +
      '<line x1="317" y1="'+vcy+'" x2="343" y2="'+vcy+'"/>' +
      '<line x1="323.5" y1="'+(vcy-11.3)+'" x2="336.5" y2="'+(vcy+11.3)+'"/>' +
      '<line x1="336.5" y1="'+(vcy-11.3)+'" x2="323.5" y2="'+(vcy+11.3)+'"/></g>';
  }
  out += '<g class="anim-layer">' + animHtml + '</g>';
  out += '</svg>';
  return out;
}
function tcaDiagram(steps){
  var W = 360, H = 368, cx = 180, cy = 184, R = 124, r = 44;
  var out = '<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="クエン酸回路 円形図">';
  out += '<circle cx="'+cx+'" cy="'+cy+'" r="'+R+'" fill="none" stroke="#D0D0C8" stroke-width="1.5" stroke-dasharray="4 4"/>';
  steps.forEach(function(step,i){
    var a1 = -Math.PI/2 + i*(Math.PI*2/8);
    var a2 = -Math.PI/2 + (i+1)*(Math.PI*2/8);
    var am = (a1+a2)/2;
    var ax = cx + R*Math.cos(am), ay = cy + R*Math.sin(am);
    var bn = stepBottleneck(step) || stepBottleneck(steps[(i+1)%8]);
    var cls = bn ? " bottleneck" : "";
    /* tangent arrowhead */
    var tx = -Math.sin(am), ty = Math.cos(am);
    var px = Math.cos(am), py = Math.sin(am);
    out += '<path class="arrow-head'+cls+'" d="M'+(ax+tx*8)+' '+(ay+ty*8)+' L'+(ax-tx*6+px*5)+' '+(ay-ty*6+py*5)+' L'+(ax-tx*6-px*5)+' '+(ay-ty*6-py*5)+' Z"/>';
  });
  out += '<text class="center-label" x="'+cx+'" y="'+(cy-16)+'" text-anchor="middle">回転数</text>';
  out += '<text class="center-value" x="'+cx+'" y="'+(cy+8)+'" text-anchor="middle">2.0</text>';
  out += '<text class="center-label" x="'+cx+'" y="'+(cy+28)+'" text-anchor="middle">回／グルコース1分子</text>';
  steps.forEach(function(step,i){
    var a = -Math.PI/2 + i*(Math.PI*2/8);
    var x = cx + R*Math.cos(a), y = cy + R*Math.sin(a);
    var bn = stepBottleneck(step);
    out += '<g class="node'+(bn?" bottleneck":"")+'" data-step="'+step.id+'" tabindex="0" role="button" aria-label="'+esc(step.substrate+"から"+step.product)+'">';
    out += '<circle cx="'+x+'" cy="'+y+'" r="'+r+'"/>';
    out += '<text class="n-num" x="'+x+'" y="'+(y-r+13)+'" text-anchor="middle">'+step.num+'</text>';
    var main = state.resolution==="simple" ? step.product : step.product;
    var lines = wrapText(main, 7);
    lines.forEach(function(line,j){
      out += '<text class="n-main" x="'+x+'" y="'+(y-4+(j-(lines.length-1)/2)*15)+'" text-anchor="middle" dominant-baseline="middle" font-size="12.5">'+esc(line)+'</text>';
    });
    var sub = "";
    if(state.resolution==="detail") sub = step.energy;
    else if(step.cofactors.length) sub = step.cofactors.map(function(id){return cofactorById(id).symbol;}).join("·");
    if(sub) out += '<text class="n-energy" x="'+x+'" y="'+(y+r-12)+'" text-anchor="middle">'+esc(sub)+'</text>';
    out += '</g>';
  });
  var animHtml = '<path id="tcaFlowPath" d="M'+cx+' '+(cy-R)+' A'+R+' '+R+' 0 1 1 '+(cx-0.01)+' '+(cy-R)+'" fill="none" stroke="none"/>';
  steps.forEach(function(step,i){
    if(!stepBottleneck(step)) return;
    var a = -Math.PI/2 + i*(Math.PI*2/8) - 0.34;
    animHtml += '<circle class="warn-pulse" cx="'+(cx+R*Math.cos(a))+'" cy="'+(cy+R*Math.sin(a))+'" r="10"/>';
  });
  for(var d=0;d<6;d++) animHtml += '<circle class="flow-dot" data-path="tcaFlowPath" data-kind="tca" data-offset="'+(d/6)+'" cx="'+cx+'" cy="'+(cy-R)+'" r="4"/>';
  out += '<g class="anim-layer">' + animHtml + '</g>';
  out += '</svg>';
  return out;
}
function pdhDiagram(steps){
  var step = steps[0];
  var bn = stepBottleneck(step);
  var W = 360, H = 300;
  var out = '<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="PDHリンク反応">';
  out += '<rect class="membrane" x="8" y="8" width="'+(W-16)+'" height="'+(H-16)+'" rx="10"/>';
  out += '<text class="center-label" x="'+(W/2)+'" y="34" text-anchor="middle">ミトコンドリア／マトリックス</text>';
  out += '<g class="node" data-step="'+step.id+'" tabindex="0"><rect x="80" y="48" width="200" height="44" rx="6"/>' +
         '<text class="n-main" x="'+(W/2)+'" y="70" text-anchor="middle" dominant-baseline="middle">ピルビン酸 ×2</text></g>';
  out += arrowV(W/2, 94, 122, bn);
  out += '<g class="node'+(bn?" bottleneck":"")+'" data-step="'+step.id+'" tabindex="0" role="button" aria-label="PDH複合体">';
  out += '<rect x="45" y="124" width="270" height="72" rx="6"/>';
  out += '<text class="n-num" x="58" y="142">関門／PDH複合体</text>';
  if(bn) out += '<text class="n-num" x="302" y="142" text-anchor="end" style="fill:#FF5500">▲ 詰まり</text>';
  out += '<text class="n-main" x="'+(W/2)+'" y="162" text-anchor="middle" font-size="15">PDH複合体</text>';
  var syms = step.cofactors.map(function(id){return cofactorById(id).symbol;}).join(" · ");
  out += '<text class="n-energy" x="'+(W/2)+'" y="183" text-anchor="middle">'+esc(state.resolution==="simple" ? step.energy : syms)+'</text>';
  out += '</g>';
  out += arrowV(W/2, 198, 226, bn);
  if(bn) out += '<g class="anim-layer"><circle class="warn-pulse" cx="'+(W/2)+'" cy="110" r="10"/></g>';
  out += '<g class="node" data-step="'+step.id+'" tabindex="0"><rect x="80" y="228" width="200" height="44" rx="6"/>' +
         '<text class="n-main" x="'+(W/2)+'" y="250" text-anchor="middle" dominant-baseline="middle">アセチルCoA ×2</text></g>';
  out += '</svg>';
  return out;
}

function renderPhaseTabs(){
  $("phaseTabs").innerHTML = D.phases.map(function(p){
    var bn = stepsOf(p.id).some(stepBottleneck);
    return '<button type="button" role="tab" class="phase-tab'+(state.phase===p.id?" is-active":"")+(bn?" has-bottleneck":"")+'" data-phase="'+p.id+'" aria-selected="'+(state.phase===p.id)+'">' +
      '<span class="p-dot"></span><span class="p-num mono">'+p.num+'</span><span class="p-name">'+p.name+'</span></button>';
  }).join("");
}
function renderDiagram(){
  var phase = phaseById(state.phase);
  var steps = stepsOf(state.phase);
  $("phaseInfo").innerHTML =
    '<div class="ph-title">'+esc(phase.name)+'</div>' +
    '<div class="ph-meta mono">'+esc(phase.place)+'</div>' +
    '<p class="ph-summary">'+esc(phase.summary)+'</p>' +
    '<span class="ph-yield mono">'+esc(phase.yieldText)+'</span>';
  var html;
  if(state.phase==="tca") html = tcaDiagram(steps);
  else if(state.phase==="pdh") html = pdhDiagram(steps);
  else if(state.phase==="etc") html = linearDiagram(steps, {membrane:true});
  else html = linearDiagram(steps, {});
  $("diagramWrap").innerHTML = html;
  Array.prototype.forEach.call($("diagramWrap").querySelectorAll(".node"), function(node){
    node.addEventListener("click", function(){ openDetail(node.getAttribute("data-step")); });
    node.addEventListener("keydown", function(e){
      if(e.key==="Enter" || e.key===" "){ e.preventDefault(); openDetail(node.getAttribute("data-step")); }
    });
  });
  renderStepList(steps);
}
function renderStepList(steps){
  var el = $("stepList");
  if(!el) return;
  el.innerHTML = '<div class="step-list-head mono">ステップ一覧</div>' + steps.map(function(step){
    var bn = stepBottleneck(step);
    var title = step.label ? step.label : step.substrate+" → "+step.product;
    var syms = step.cofactors.length
      ? step.cofactors.map(function(id){ return cofactorById(id).symbol; }).join(" · ")
      : "補因子なし";
    return '<button type="button" class="step-row'+(bn?" bottleneck":"")+'" data-step-row="'+step.id+'">' +
      '<span class="sr-num mono">'+step.num+'</span>' +
      '<span class="sr-main"><span class="sr-title">'+esc(title)+'</span>' +
      '<span class="sr-sub">'+esc(step.enzyme)+' ／ '+esc(syms)+'</span></span>' +
      '<span class="sr-energy mono">'+esc(step.energy)+'</span>' +
      (bn ? '<span class="sr-badge mono">▲ 詰まり</span>' : '<span class="sr-arrow" aria-hidden="true">›</span>') +
      '</button>';
  }).join("");
  Array.prototype.forEach.call(el.querySelectorAll("[data-step-row]"), function(btn){
    btn.addEventListener("click", function(){ openDetail(btn.getAttribute("data-step-row")); });
  });
}
function renderResolution(){
  Array.prototype.forEach.call($("resolutionToggle").querySelectorAll("button"), function(b){
    b.classList.toggle("is-active", b.getAttribute("data-res")===state.resolution);
  });
}

/* ---------- Cofactor matrix ---------- */
function renderMatrix(){
  var toggles = D.cofactors.filter(function(c){return c.toggle;});
  $("cofactorGrid").innerHTML = toggles.map(function(c){
    var on = state.cofactors[c.id];
    return '<button type="button" class="cofactor-cell '+(on?"is-on":"is-off")+'" data-cofactor="'+c.id+'" aria-pressed="'+on+'" aria-label="'+esc(c.name)+' '+(on?"入":"切")+'">' +
      '<span class="cf-symbol">'+esc(c.symbol)+'</span>' +
      '<span class="cf-name">'+esc(c.name)+'<br><span class="cf-state">'+(on?"入":"切")+'</span></span>' +
      '<span class="switch" aria-hidden="true"></span></button>';
  }).join("");
  Array.prototype.forEach.call($("cofactorGrid").querySelectorAll("[data-cofactor]"), function(btn){
    btn.addEventListener("click", function(){
      var id = btn.getAttribute("data-cofactor");
      state.cofactors[id] = !state.cofactors[id];
      save(); refreshSimulation();
    });
  });
}
function refreshSimulation(){
  renderMeter(); renderPhaseTabs(); renderDiagram(); renderMatrix(); renderCofactorCards();
  if($("pathwayModel")) renderPathwaySliders();
}

/* ---------- Detail sheet ---------- */
var lastFocus = null;
function openDetail(stepId){
  var step = stepById(stepId);
  if(!step) return;
  var phase = phaseById(step.phase);
  var chips = step.cofactors.length
    ? step.cofactors.map(function(id){
        var c = cofactorById(id);
        var off = isOff(id);
        return '<span class="cf-chip'+(off?" off":"")+'">'+esc(c.symbol)+(off?" 切":"")+'</span>';
      }).join("")
    : '<span class="cf-chip">なし</span>';
  var title = step.label ? esc(step.label) : esc(step.substrate)+' <span class="arrow-txt">→</span> '+esc(step.product);
  $("detailContent").innerHTML =
    '<div class="detail-phase">'+esc(phase.num+" "+phase.name+"／"+phase.place)+'</div>' +
    '<div class="detail-title">'+title+'</div>' +
    '<p class="detail-enzyme">'+esc(step.enzyme)+'</p>' +
    '<div class="detail-grid">' +
      '<div class="detail-cell"><h3>基質 → 生成物</h3><p>'+esc(step.substrate)+' → '+esc(step.product)+'</p></div>' +
      '<div class="detail-cell"><h3>エネルギー収支</h3><p>'+esc(step.energy)+'</p></div>' +
      '<div class="detail-cell" style="grid-column:1/-1"><h3>必要な補因子</h3><div class="cf-chips">'+chips+'</div></div>' +
    '</div>' +
    '<div class="detail-feeling"><h3>滞ったときの体感</h3>'+esc(step.feeling)+'</div>';
  lastFocus = document.activeElement;
  $("sheetBackdrop").hidden = false;
  $("detailSheet").hidden = false;
  $("sheetClose").focus();
}
function closeDetail(){
  $("sheetBackdrop").hidden = true;
  $("detailSheet").hidden = true;
  if(lastFocus && lastFocus.focus) lastFocus.focus();
}

/* ---------- Cofactors tab ---------- */
function renderCofactorCards(){
  var nav = $("cofactorNav");
  if(nav){
    nav.innerHTML = D.cofactors.map(function(c){
      var off = c.toggle && !state.cofactors[c.id];
      return '<button type="button" class="cf-nav-chip mono'+(off?" is-off":"")+'" data-cf-nav="'+c.id+'">'+esc(c.symbol)+(off?" 切":"")+'</button>';
    }).join("");
    Array.prototype.forEach.call(nav.querySelectorAll("[data-cf-nav]"), function(btn){
      btn.addEventListener("click", function(){
        var card = document.getElementById("cf-card-"+btn.getAttribute("data-cf-nav"));
        if(card) card.scrollIntoView({behavior: state.anim ? "smooth" : "auto", block:"start"});
      });
    });
  }
  $("cofactorCards").innerHTML = D.cofactors.map(function(c){
    var steps = D.steps.filter(function(s){return s.cofactors.indexOf(c.id)>=0;});
    var off = c.toggle && !state.cofactors[c.id];
    var stateTxt = c.toggle ? (off ? "切" : "入") : "参考";
    var chips = steps.map(function(s){
      var ph = phaseById(s.phase);
      var name = s.label || (s.substrate+" → "+s.product);
      return '<button type="button" class="step-chip" data-jump="'+s.id+'"><span class="chip-phase">'+esc(ph.name)+'</span>'+esc(name)+'</button>';
    }).join("");
    return '<article class="cf-card'+(off?" is-off":"")+'" id="cf-card-'+c.id+'">' +
      '<div class="cf-card-head"><span class="sym">'+esc(c.symbol)+'</span><span class="nm">'+esc(c.name)+'</span>' +
      '<span class="kind">'+esc(c.kind)+'</span><span class="state">'+stateTxt+'</span></div>' +
      '<div class="cf-sec"><h3>役割</h3><p>'+esc(c.role)+'</p></div>' +
      '<div class="cf-sec"><h3>関与する全ステップ（'+steps.length+'）</h3><div class="step-chips">'+chips+'</div></div>' +
      '<div class="cf-sec"><h3>不足・機能低下時のモデル挙動</h3><p>'+esc(c.bottleneck)+'</p></div>' +
      '<div class="cf-sec"><h3>関連する体感サイン</h3><p>'+esc(c.signs)+'</p></div>' +
      '</article>';
  }).join("");
  Array.prototype.forEach.call($("cofactorCards").querySelectorAll("[data-jump]"), function(btn){
    btn.addEventListener("click", function(){
      var step = stepById(btn.getAttribute("data-jump"));
      state.phase = step.phase; save();
      switchTab("circuit");
      renderPhaseTabs(); renderDiagram();
      openDetail(step.id);
    });
  });
}

/* ---------- Pathways tab ---------- */
function renderFuel(){
  Array.prototype.forEach.call($("fuelToggle").querySelectorAll("button"), function(b){
    b.classList.toggle("is-active", b.getAttribute("data-fuel")===state.fuel);
  });
  var html;
  if(state.fuel==="glucose"){
    html =
    '<div class="route">' +
      '<div class="route-box"><div><div class="rb-name">グルコース</div><div class="rb-sub">食事・グリコーゲン由来</div></div><div class="rb-yield">開始</div></div>' +
      '<div class="route-arrow">↓</div>' +
      '<div class="route-box"><div><div class="rb-name">解糖系</div><div class="rb-sub">細胞質基質</div></div><div class="rb-yield">正味ATP +2<br>細胞質NADH +2</div></div>' +
      '<div class="route-arrow">↓</div>' +
      '<div class="route-box"><div><div class="rb-name">PDHリンク反応</div><div class="rb-sub">B1・B2・B3・B5・リポアミド</div></div><div class="rb-yield">NADH +2<br>CO₂ +2</div></div>' +
      '<div class="route-arrow hot">↓ アセチルCoA ×2</div>' +
      '<div class="route-box"><div><div class="rb-name">クエン酸回路 ×2周</div><div class="rb-sub">マトリックス（複合体IIは内膜）</div></div><div class="rb-yield">GTP/ATP +2<br>NADH +6 / FADH₂相当 +2</div></div>' +
      '<div class="route-arrow">↓</div>' +
      '<div class="route-box"><div><div class="rb-name">電子伝達系＋ATP合成酵素</div><div class="rb-sub">内膜・酸化的リン酸化</div></div><div class="rb-yield">ATP 約26〜28</div></div>' +
    '</div>' +
    '<table class="compare-table"><tr><th>項目</th><th>糖質モード</th></tr>' +
    '<tr><td>合計ATP</td><td class="mono">約30〜32 / グルコース（基質レベル4＋酸化的リン酸化26〜28）</td></tr>' +
    '<tr><td>速度</td><td>解糖系は速く、NAD⁺再生が続けば酸素なしでもATPを作れる</td></tr>' +
    '<tr><td>弱点</td><td>PDH調節、NAD⁺再生、酸素供給。乳酸は老廃物ではなく再利用可能な燃料でもある</td></tr></table>' +
    '<p class="note-text" style="margin-top:10px">本アプリのメーター上限32は、細胞質NADHがリンゴ酸-アスパラギン酸シャトルで入る前提です。グリセロールリン酸シャトルでは約30 ATPになります。</p>';
  } else {
    html =
    '<div class="route">' +
      '<div class="route-box"><div><div class="rb-name">脂肪酸／ケトン体</div><div class="rb-sub">脂肪酸は主に脂肪組織、ケトン体は肝臓で生成</div></div><div class="rb-yield">開始</div></div>' +
      '<div class="route-box skip"><div><div class="rb-name">解糖系</div><div class="rb-sub">スキップ</div></div><div class="rb-yield">—</div></div>' +
      '<div class="route-box skip"><div><div class="rb-name">PDHリンク反応</div><div class="rb-sub">脂肪酸・ケトン体由来のアセチルCoAはPDHを通らない</div></div><div class="rb-yield">—</div></div>' +
      '<div class="route-arrow hot">↓ β酸化 / ケトン体分解</div>' +
      '<div class="route-box"><div><div class="rb-name">アセチルCoA</div><div class="rb-sub">β酸化1周ごとにNADH＋FADH₂相当の電子。長鎖脂肪酸はカルニチン輸送を経る</div></div><div class="rb-yield">供給</div></div>' +
      '<div class="route-arrow">↓</div>' +
      '<div class="route-box"><div><div class="rb-name">クエン酸回路</div><div class="rb-sub">マトリックス（複合体IIは内膜）</div></div><div class="rb-yield">GTP/ATP +1 / 周<br>NADH +3 / FADH₂相当 +1</div></div>' +
      '<div class="route-arrow">↓</div>' +
      '<div class="route-box"><div><div class="rb-name">電子伝達系＋ATP合成酵素</div><div class="rb-sub">内膜・酸素が最終電子受容体</div></div><div class="rb-yield">ATP の大半</div></div>' +
    '</div>' +
    '<table class="compare-table"><tr><th>項目</th><th>脂質モード</th></tr>' +
    '<tr><td>合計ATP</td><td class="mono">パルミチン酸（C16:0）1分子で正味約106 ATP</td></tr>' +
    '<tr><td>速度</td><td>酸化的リン酸化に依存し、解糖系より立ち上がりは遅い。酸素あたりのATP効率は糖よりやや低い</td></tr>' +
    '<tr><td>弱点</td><td>カルニチン輸送、β酸化酵素、B2・B3・B5、Qプール、酸素供給</td></tr></table>' +
    '<p class="note-text" style="margin-top:10px">β酸化のFAD側電子はETF→ETF-ユビキノン酸化還元酵素→Qプールへ入り、複合体IIを通りません。パルミチン酸は活性化に2 ATP相当を使い、7周で8アセチルCoA・7NADH・7FADH₂相当を生じて正味約106 ATPです。ケトン体は肝臓で作られ、SCOTを欠く肝臓では使われず、肝外組織でβ-ヒドロキシ酪酸1分子あたり約21.5 ATP、アセト酢酸1分子あたり約19 ATPになります。</p>';
  }
  $("fuelView").innerHTML = html;
}
function renderPresets(){
  $("presetGrid").innerHTML = D.presets.map(function(p){
    return '<button type="button" class="preset-btn'+(state.preset===p.id?" is-active":"")+'" data-preset="'+p.id+'">' +
      '<span class="pr-name">'+p.name+'</span></button>';
  }).join("");
  Array.prototype.forEach.call($("presetGrid").querySelectorAll("[data-preset]"), function(btn){
    btn.addEventListener("click", function(){
      state.preset = btn.getAttribute("data-preset");
      var p = D.presets.filter(function(x){return x.id===state.preset;})[0];
      if(p){ state.fuelMix = p.mix; state.load = p.load; }
      save(); renderPresets(); renderPathwaySliders();
    });
  });
  if(state.preset==="custom"){
    $("presetView").innerHTML = '<p class="preset-note">手動調整中／燃料の割合・負荷スライダーで調整中です。場面を選ぶと代表的な状態に戻ります。</p>';
    return;
  }
  var p = D.presets.filter(function(x){return x.id===state.preset;})[0] || D.presets[0];
  var bars = D.phases.map(function(ph){
    var v = p.bars[ph.id];
    return '<div class="util-row"><span class="u-name">'+esc(ph.name)+'</span>' +
      '<span class="util-track"><span class="util-fill'+(v>=85?" hot":"")+'" style="width:'+v+'%"></span></span>' +
      '<span class="u-val">'+v+'%</span></div>';
  }).join("");
  $("presetView").innerHTML =
    '<div class="preset-meta"><span class="meta-chip">燃料：'+esc(p.fuel)+'</span>' +
    '<span class="meta-chip'+(p.lactate==="高"?" hot":"")+'">乳酸：'+esc(p.lactate)+'</span></div>' +
    bars + '<p class="preset-note">'+esc(p.note)+'</p>';
}

/* ---------- Quiz ---------- */
function quizCorrectCount(){
  return state.quiz.answers.filter(function(a,i){ return a === D.quiz[i].answer; }).length;
}
function renderQuiz(){
  var q = state.quiz;
  var total = D.quiz.length;
  var answered = q.answers.length;
  var correct = quizCorrectCount();
  $("quizScore").textContent = answered ? ("得点 " + correct + "/" + answered + (q.best!==null ? "　最高 " + q.best + "/" + total : "")) : (q.best!==null ? "最高 " + q.best + "/" + total : "");
  var progress = D.quiz.map(function(_,i){
    var cls = "";
    if(i < answered) cls = q.answers[i]===D.quiz[i].answer ? "done" : "wrong";
    return '<i class="'+cls+'"></i>';
  }).join("");
  if(q.finished || q.index >= total){
    var pct = Math.round(correct/total*100);
    $("quizView").innerHTML =
      '<div class="quiz-progress">'+progress+'</div>' +
      '<div class="quiz-result"><div class="quiz-qnum">結果</div>' +
      '<div class="big">'+correct+' / '+total+'</div>' +
      '<p class="sub">正答率 '+pct+'%'+(q.best!==null ? '（最高 '+q.best+'/'+total+'）' : '')+'</p></div>' +
      '<button type="button" class="quiz-next" id="quizRetry">もう一度挑戦する</button>';
    $("quizRetry").addEventListener("click", function(){
      state.quiz.index = 0; state.quiz.answers = []; state.quiz.finished = false;
      save(); renderQuiz();
    });
    return;
  }
  var item = D.quiz[q.index];
  var chosen = q.answers[q.index];
  var keys = ["ア","イ","ウ","エ"];
  var opts = item.options.map(function(opt,i){
    var cls = "";
    if(chosen !== undefined){
      if(i === item.answer) cls = " is-correct";
      else if(i === chosen) cls = " is-wrong";
    }
    return '<button type="button" class="quiz-option'+cls+'" data-opt="'+i+'"'+(chosen!==undefined?" disabled":"")+'>' +
      '<span class="opt-key">'+keys[i]+'</span><span>'+esc(opt)+'</span></button>';
  }).join("");
  var explain = "";
  if(chosen !== undefined){
    var ok = chosen === item.answer;
    explain = '<div class="quiz-explain"><span class="verdict'+(ok?"":" bad")+'">'+(ok?"正解":"不正解")+'</span>'+esc(item.explain)+'</div>' +
      '<button type="button" class="quiz-next" id="quizNext">'+(q.index+1>=total ? "結果を見る" : "次の問題へ")+'</button>';
  }
  $("quizView").innerHTML =
    '<div class="quiz-progress">'+progress+'</div>' +
    '<div class="quiz-qnum">問題 '+(q.index+1)+' / '+total+'</div>' +
    '<p class="quiz-question">'+esc(item.q)+'</p>' +
    '<div class="quiz-options">'+opts+'</div>' + explain;
  Array.prototype.forEach.call($("quizView").querySelectorAll("[data-opt]"), function(btn){
    btn.addEventListener("click", function(){
      if(state.quiz.answers[state.quiz.index] !== undefined) return;
      state.quiz.answers[state.quiz.index] = Number(btn.getAttribute("data-opt"));
      save(); renderQuiz();
    });
  });
  var next = $("quizNext");
  if(next) next.addEventListener("click", function(){
    if(state.quiz.index+1 >= total){
      state.quiz.finished = true;
      state.quiz.plays = (state.quiz.plays||0) + 1;
      var c = quizCorrectCount();
      if(state.quiz.best===null || c > state.quiz.best) state.quiz.best = c;
    } else {
      state.quiz.index += 1;
    }
    save(); renderQuiz();
  });
}


/* ---------- Animation ---------- */
var flowDist = {tca:0, etc:0, proton:0};
var rotorAngle = 0, lastFrame = null, rafId = null;
function animFrame(ts){
  rafId = null;
  if(!state.anim) return;
  if(lastFrame===null) lastFrame = ts;
  var dt = Math.min(50, ts - lastFrame);
  lastFrame = ts;
  var sim = lastSim || simulate();
  flowDist.tca += dt * 0.075 * Math.max(0.04, sim.tcaFlux);
  var etcFactor = Math.max(0.04, sim.etcCap);
  flowDist.etc += dt * 0.055 * etcFactor;
  flowDist.proton += dt * 0.045 * etcFactor;
  rotorAngle = (rotorAngle + dt * 0.32 * (sim.eff/100)) % 360;
  if(!$("panel-circuit").hidden){
    Array.prototype.forEach.call(document.querySelectorAll(".flow-dot[data-path]"), function(dot){
      var path = document.getElementById(dot.getAttribute("data-path"));
      if(!path || !path.getTotalLength) return;
      var len = path.getTotalLength();
      var kind = dot.getAttribute("data-kind");
      var base = kind==="tca" ? flowDist.tca : kind==="proton" ? flowDist.proton : flowDist.etc;
      var pos = ((base + parseFloat(dot.getAttribute("data-offset"))*len) % len + len) % len;
      var pt = path.getPointAtLength(pos);
      dot.setAttribute("cx", pt.x); dot.setAttribute("cy", pt.y);
    });
    var rotor = document.getElementById("etcRotor");
    if(rotor) rotor.setAttribute("transform", "rotate("+rotorAngle+" "+rotor.getAttribute("data-cx")+" "+rotor.getAttribute("data-cy")+")");
  }
  rafId = requestAnimationFrame(animFrame);
}
function applyAnim(){
  document.body.classList.toggle("anim-off", !state.anim);
  var btn = $("animToggle");
  btn.textContent = state.anim ? "動き：入" : "動き：切";
  btn.setAttribute("aria-pressed", String(state.anim));
  if(state.anim){
    if(rafId===null){ lastFrame = null; rafId = requestAnimationFrame(animFrame); }
  } else if(rafId!==null){
    cancelAnimationFrame(rafId); rafId = null;
  }
}

/* ---------- Symptom rescue ---------- */
function renderSymptoms(){
  $("symptomCards").innerHTML = D.symptoms.map(function(sy,i){
    var chips = sy.cofactors.map(function(id){
      return '<span class="cf-chip">'+esc(cofactorById(id).symbol)+'</span>';
    }).join("");
    return '<details class="symptom-card"><summary><span class="sy-num">症状'+(i+1)+'</span>' +
      '<span class="sy-title">'+esc(sy.title)+'</span></summary>' +
      '<div class="symptom-body"><p>'+esc(sy.mechanism)+'</p>' +
      '<div class="cf-chips">'+chips+'</div><p>'+esc(sy.aux)+'</p>' +
      '<button type="button" class="reproduce-btn" data-symptom="'+sy.id+'">この状態をシミュレーターで再現</button>' +
      '</div></details>';
  }).join("");
  Array.prototype.forEach.call($("symptomCards").querySelectorAll("[data-symptom]"), function(btn){
    btn.addEventListener("click", function(){
      var sy = D.symptoms.filter(function(x){return x.id===btn.getAttribute("data-symptom");})[0];
      if(!sy) return;
      for(var k in state.cofactors) state.cofactors[k] = true;
      sy.reproduceOff.forEach(function(id){ if(id in state.cofactors) state.cofactors[id] = false; });
      state.phase = sy.phase;
      save();
      switchTab("circuit");
      refreshSimulation();
      var node = $("diagramWrap").querySelector('[data-step="'+sy.stepId+'"]');
      if(node){
        node.classList.add("selected");
        node.scrollIntoView({behavior: state.anim ? "smooth" : "auto", block:"center"});
      }
    });
  });
}

/* ---------- Pathways sliders ---------- */
function clamp(v,lo,hi){ return Math.max(lo, Math.min(hi, v)); }
function pathwayModel(mix, load){
  var m = mix/100, L = load/100;
  var glycolysis = clamp((1-m)*(16 + 84*Math.pow(L,1.25)) + m*(5 + 26*L*L), 2, 100);
  var beta = clamp(m*(24 + 76*L)*(1 - 0.38*L*L) + (1-m)*(4 + 10*L), 2, 100);
  var tca = clamp(28 + 66*L*(0.72 + 0.28*m) - 26*Math.max(0,L-0.78)/0.22*(1-m), 5, 100);
  var etc = clamp(28 + 68*L*(0.7 + 0.3*m) - 22*Math.max(0,L-0.8)/0.2, 5, 100);
  var eff = 98
    - 34*Math.max(0,L-0.62)/0.38*(1 - 0.45*m)
    - 26*m*Math.max(0,L-0.68)/0.32
    - 6*m*(1-L);
  var lactate = clamp((1-m)*Math.pow(L,2.2)*112 + m*Math.pow(L,3)*38 - 4, 0, 100);
  return {glycolysis:glycolysis, beta:beta, tca:tca, etc:etc,
          eff:clamp(eff,40,99), lactate:lactate};
}
function renderPathwaySliders(){
  var mix = clamp(Math.round(state.fuelMix),0,100);
  var load = clamp(Math.round(state.load),0,100);
  state.fuelMix = mix; state.load = load;
  $("fuelMixSlider").value = mix;
  $("loadSlider").value = load;
  $("fuelMixValue").textContent = "糖質 "+(100-mix)+"% / 脂質 "+mix+"%";
  $("loadValue").textContent = load+"%";
  var model = pathwayModel(mix, load);
  var sim = lastSim || simulate();
  var effPred = model.eff * (sim.eff/100);
  var lactateVal = clamp(model.lactate*0.7 + sim.lactate*0.3, 0, 100);
  var rows = [["解糖系",model.glycolysis],["β酸化",model.beta],
              ["クエン酸回路",model.tca],["電子伝達系",model.etc]];
  var bars = rows.map(function(r){
    var v = Math.round(r[1]);
    return '<div class="util-row"><span class="u-name">'+r[0]+'</span>' +
      '<span class="util-track"><span class="util-fill'+(v>=85?" hot":"")+'" style="width:'+v+'%"></span></span>' +
      '<span class="u-val">'+v+'%</span></div>';
  }).join("");
  $("pathwayModel").innerHTML = bars +
    '<div class="model-summary">' +
    '<div class="model-cell"><h3>予想ATP産生効率</h3><span class="model-value'+(effPred<70?" warn":"")+'">'+Math.round(effPred)+'%</span></div>' +
    '<div class="model-cell"><h3>乳酸の危険度</h3><span class="model-value'+(lactateVal>=60?" warn":"")+'">'+riskLabel(lactateVal)+'</span></div>' +
    '</div>';
}
function onSliderInput(){
  state.fuelMix = Number($("fuelMixSlider").value);
  state.load = Number($("loadSlider").value);
  state.preset = "custom";
  var fuel = state.fuelMix >= 50 ? "lipid" : "glucose";
  if(fuel !== state.fuel){ state.fuel = fuel; renderFuel(); }
  Array.prototype.forEach.call($("presetGrid").querySelectorAll("[data-preset]"), function(b){
    b.classList.remove("is-active");
  });
  save(); renderPathwaySliders();
}

/* ---------- JSON export / import ---------- */
function exportJson(){
  var payload = {
    app:"ATP ENGINE", version:7, dataRevision:(D.meta&&D.meta.revision)||"2026-12-30", exportedAt:new Date().toISOString(),
    state:{resolution:state.resolution, fuel:state.fuel, preset:state.preset,
           phase:state.phase, cofactors:state.cofactors, quiz:state.quiz,
           anim:state.anim, fuelMix:state.fuelMix, load:state.load,
           metaphor:state.metaphor, course:state.course}
  };
  var blob = new Blob([JSON.stringify(payload,null,2)], {type:"application/json"});
  var url = URL.createObjectURL(blob);
  var a = document.createElement("a");
  a.href = url; a.download = "atp-engine-data.json";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function(){ URL.revokeObjectURL(url); }, 1000);
  var st = $("dataStatus"); st.textContent = "書き出し完了／atp-engine-data.json"; st.classList.remove("warn");
}
function importJson(file){
  var st = $("dataStatus");
  var reader = new FileReader();
  reader.onload = function(){
    try{
      var data = JSON.parse(String(reader.result));
      var src = data && data.state ? data.state : data;
      if(!src || typeof src !== "object") throw new Error("invalid");
      if(["simple","standard","detail"].indexOf(src.resolution)>=0) state.resolution = src.resolution;
      if(["glucose","lipid"].indexOf(src.fuel)>=0) state.fuel = src.fuel;
      if(typeof src.preset === "string") state.preset = src.preset;
      if(D.phases.some(function(p){return p.id===src.phase;})) state.phase = src.phase;
      if(src.cofactors) for(var k in state.cofactors) if(k in src.cofactors) state.cofactors[k] = !!src.cofactors[k];
      if(src.quiz && Array.isArray(src.quiz.answers)) state.quiz = Object.assign(state.quiz, src.quiz);
      if(typeof src.anim === "boolean") state.anim = src.anim;
      if(typeof src.fuelMix === "number") state.fuelMix = clamp(src.fuelMix,0,100);
      if(typeof src.load === "number") state.load = clamp(src.load,0,100);
      if(["plain","power","factory","wheel"].indexOf(src.metaphor)>=0) state.metaphor = src.metaphor;
      if(src.course && typeof src.course === "object") state.course = Object.assign(state.course, src.course);
      save();
      renderResolution(); refreshSimulation(); renderFuel(); renderPresets(); renderQuiz(); renderGuide(); applyAnim();
      st.textContent = "読み込み完了／設定を反映しました"; st.classList.remove("warn");
    }catch(e){
      st.textContent = "読み込み失敗／JSONを確認してください"; st.classList.add("warn");
    }
  };
  reader.readAsText(file);
}

/* ---------- Guide tab (beginner) ---------- */
var METAPHORS = {
  plain:{label:"通常",
    atp:["ATPは、体の中で使える「エネルギーの通貨」です。",
         "食べ物から取り出したエネルギーで、ADP＋リン酸（Pi）からATPが作られます（充電）。",
         "筋肉を動かす・体温を保つ・ものを作るなど、仕事をするときにATPがADPに戻ってエネルギーを渡します（放電）。"],
    mito:"ミトコンドリアは、食べ物由来の燃料を酸素で燃やし、そのエネルギーでATPを大量に作る場所です。グルコース1分子から作れる約30〜32 ATPの大部分は、ここで作られます。",
    etc:"電子伝達系は、NADHなどから受け取った電子を複合体I→III→IVへ渡しながら、水素イオン（H⁺）を膜間腔へ汲み上げます。そのH⁺がATP合成酵素を通って戻る流れで、ATPが作られます。",
    cofactor:"補因子は、酵素が働くために必要な「相棒」です。ビタミンB群やマグネシウム、鉄などが部品や運び手として関わり、足りないと回路のどこかが渋滞します。"},
  power:{label:"発電所",
    atp:["ATPは、発電所から家庭へ送られる「電気」のようなものです。",
         "食べ物は燃料、ミトコンドリアは発電所。燃料を燃やして電気（ATP）を作ります。",
         "電気を使うと電池切れ（ADP）になり、また発電所で充電されて戻ってきます。"],
    mito:"ミトコンドリアは細胞の中の発電所です。燃料（アセチルCoA）を酸素で燃やし、タービンを回して電気（ATP）を量産します。",
    etc:"複合体I・III・IVは、ダムの上流（膜間腔）へ水（H⁺）を汲み上げるポンプ。たまった水がATP合成酵素というタービンを通って流れ落ちると、電気（ATP）が生まれます。",
    cofactor:"補因子は発電所の部品や潤滑油です。部品が欠けるとタービンのどこかが止まり、発電量が落ちます。"},
  factory:{label:"工場",
    atp:["ATPは、工場の中で使える「共通の作業コイン」です。",
         "原材料（食べ物）を加工してコインを作り、各部署がコインと引き換えに仕事を進めます。",
         "使われたコイン（ADP）は回収され、また加工ラインで新しいコインに作り直されます。"],
    mito:"ミトコンドリアは、原材料を最終製品（ATP）に仕上げる本工場です。解糖系は細胞質での「下処理ライン」にあたります。",
    etc:"NADHは電子という荷物を運ぶトラック。荷物を受け渡すたびにベルトコンベア（複合体）が動き、最後に組立機（ATP合成酵素）がATPを組み立てます。",
    cofactor:"補因子は作業員の工具です。酵素という作業員がいても、工具がなければ加工は進みません。"},
  wheel:{label:"水車",
    atp:["ATPは、水車で挽いた「粉」のように、流れの力から作られる成果物です。",
         "水の落差（H⁺の濃度差）が大きいほど、水車はよく回ってATPがたくさん作られます。",
         "使われたATPはADPに戻り、また水車のところへ運ばれて作り直されます。"],
    mito:"ミトコンドリアは、水をためて水車を回す「ため池と水車小屋」です。内膜のひだ（クリステ）は、水車をたくさん置くための棚のようなものです。",
    etc:"複合体I・III・IVが水（H⁺）をため池（膜間腔）へ汲み上げ、ATP合成酵素という水車を通って流れ落ちる力でATPが作られます。酸素は、流れの最後を受け止める出口です。",
    cofactor:"補因子は水車の歯車や軸受けの部品です。部品が傷むと水車の回りが悪くなり、粉（ATP）の量が減ります。"}
};

var MITO_PARTS = [
  {id:"outer", name:"外膜", text:"一番外側の膜です。小さな分子は比較的通り抜けやすく、ミトコンドリアの形を保ちます。"},
  {id:"ims", name:"膜間腔", text:"外膜と内膜の間のすき間です。複合体I・III・IVが汲み上げた水素イオン（H⁺）がここにたまり、濃度差（落差）ができます。シトクロムcもこの側を移動します。"},
  {id:"inner", name:"内膜（クリステ）", text:"内側の膜で、ひだ状に折りたたまれています。このひだをクリステといい、表面積が広がることで複合体をたくさん置けます。電子伝達系とATP合成酵素はこの膜に埋まっています。"},
  {id:"matrix", name:"マトリックス", text:"一番内側の空間です。PDHリンク反応とクエン酸回路はここで進み、NADHなどが作られます。ミトコンドリア独自のDNA（mtDNA）やリボソームもここにあります。"},
  {id:"c1", name:"複合体I", text:"NADHから電子を受け取る入口です。電子をユビキノンQへ渡しながら、H⁺を4個（電子2個あたり）膜間腔へ汲み上げます。"},
  {id:"c2", name:"複合体II", text:"クエン酸回路のステップを兼ねる入口です。コハク酸から電子をQへ渡しますが、H⁺は汲み上げません。"},
  {id:"c3", name:"複合体III", text:"Qから電子を受け取り、シトクロムcへ渡します。QサイクルでH⁺を4個（電子2個あたり）膜間腔側へ放出します。"},
  {id:"c4", name:"複合体IV", text:"電子の最終出口です。酸素と反応して水を作り、H⁺を2個（電子2個あたり）汲み上げます。呼吸で取り入れた酸素の大部分はここで使われます。"},
  {id:"c5", name:"複合体V（ATP合成酵素）", text:"たまったH⁺が流れ戻る力で回転し、ADP＋リン酸からATPを作る水車のような酵素です。哺乳類では8個のH⁺で1回転し、3個のATPが作られます。"}
];
var CELL_PARTS = [
  {id:"membrane", name:"細胞膜", text:"細胞の外側を包む膜です。グルコースや脂肪酸などの燃料は、輸送体を通って細胞の中へ入ります。"},
  {id:"cytosol", name:"細胞質基質", text:"細胞の中を満たす液体部分です。解糖系はここで進み、グルコースがピルビン酸に分解されて、正味2 ATPと細胞質NADHが得られます。"},
  {id:"nucleus", name:"核", text:"DNAが入っている司令塔です。ミトコンドリアの部品の多くは、核のDNAの設計図をもとに作られます。"},
  {id:"mito", name:"ミトコンドリア", text:"ATPの大部分を作る場所です。PDHリンク反応とクエン酸回路は内側のマトリックス、電子伝達系とATP合成酵素は内膜で進みます。エネルギーをよく使う細胞ほど数が多い傾向があります。"}
];
var JOURNEY = [
  {name:"ごはん・パンなどの食べ物", sub:"でんぷんなどが消化されて糖になる", yield:"出発"},
  {name:"グルコース", sub:"血液で運ばれ、細胞の中へ入る", yield:"燃料"},
  {name:"解糖系（細胞質基質）", sub:"グルコースをピルビン酸2分子に分解", yield:"正味ATP +2"},
  {name:"PDHリンク反応（関門）", sub:"ピルビン酸をアセチルCoAに変える。B1などが関わる", yield:"NADH +2"},
  {name:"クエン酸回路（マトリックス）", sub:"アセチルCoAを酸化し、電子を回収する（2周）", yield:"NADH +6 ほか"},
  {name:"電子伝達系（内膜）", sub:"電子の流れでH⁺を汲み上げ、酸素が最後に受け取る", yield:"落差を作る"},
  {name:"ATP合成酵素", sub:"H⁺が流れ戻る力で回転し、ATPを作る", yield:"合計 約30〜32"}
];
var NUMBERS = [
  {value:"数百〜数千個", label:"1つの細胞の中の数", note:"肝細胞では1,000個前後とも。よく使う細胞ほど多い傾向"},
  {value:"0個", label:"赤血球の中の数", note:"赤血球はミトコンドリアを持たず、解糖系でATPを作る"},
  {value:"約0.5〜数μm", label:"大きさ", note:"細菌くらいの大きさ。形は細胞の中で伸び縮み・分裂する"},
  {value:"16,569塩基対", label:"ミトコンドリアDNA", note:"37個の遺伝子を持つ独自のDNA。主に母親から受け継ぐ"},
  {value:"毎秒約100回転", label:"ATP合成酵素の回転", note:"H⁺の流れで回る分子モーター。条件で速度は変わる"},
  {value:"数十kg分／日", label:"1日に作るATPの量", note:"体重に近い量を作っては使い、リサイクルしている"},
  {value:"約30〜32個", label:"グルコース1分子→ATP", note:"シャトル方式で30か32かが決まる（回路タブ参照）"},
  {value:"ひだで拡大", label:"内膜の表面積", note:"クリステのひだで、複合体を置く場所を広げている"}
];
var GLOSSARY = [
  {term:"ATP", text:"アデノシン三リン酸。体の中で使えるエネルギーの通貨。ADPに戻るときにエネルギーを渡します。"},
  {term:"ADP", text:"ATPが仕事をしてエネルギーを渡した後の姿。リン酸（Pi）をくっつけるとATPに充電されます。"},
  {term:"酵素", text:"化学反応を進めるタンパク質の作業員。決まった反応だけを、速く正確に進めます。"},
  {term:"補因子", text:"酵素が働くために必要な相棒。ビタミンB群・マグネシウム・鉄などが部品や運び手になります。"},
  {term:"基質", text:"酵素が加工する材料のこと。加工された後は生成物と呼ばれます。"},
  {term:"NADH", text:"電子と水素を運ぶ運搬役。クエン酸回路などで作られ、複合体Iへ電子を届けます。ATP換算は約2.5個分。"},
  {term:"FADH₂相当", text:"複合体IIやβ酸化からQへ渡される電子のまとまり。ATP換算は約1.5個分で、NADHより少し少なめです。"},
  {term:"アセチルCoA", text:"糖・脂肪・ケトン体など、多くの燃料が合流する共通の形。クエン酸回路の入口の材料です。"},
  {term:"プロトン（H⁺）", text:"水素イオン。膜間腔にためて濃度差（落差）を作ると、その流れでATP合成酵素が回ります。"},
  {term:"酸化的リン酸化", text:"電子伝達系の落差を使ってATPを作る仕組み全体のこと。ATPの大部分はこれで作られます。"},
  {term:"解糖系", text:"細胞質基質でグルコースをピルビン酸に分解する最初の工程。酸素がなくても回ります。"},
  {term:"クリステ", text:"ミトコンドリア内膜のひだ。表面積を広げ、複合体をたくさん置けるようにしています。"},
  {term:"マトリックス", text:"ミトコンドリアの一番内側の空間。PDHリンク反応とクエン酸回路の場所です。"},
  {term:"乳酸", text:"解糖系が速く回るときにできる物質。老廃物ではなく、別の場所で燃料として再利用もされます。"},
  {term:"活性酸素（ROS）", text:"電子伝達の途中で生じる反応性の高い酸素の仲間。少量は信号としても働き、増えすぎると負担になります。"}
];
var COURSE = [
  {title:"ATPって何？", body:"体は、食べ物のエネルギーをそのまま使うのではなく、いったんATPという共通の通貨に替えてから使います。筋肉・体温・ものづくりなど、ほとんどの仕事はATPがADPに戻るときのエネルギーで進みます。", point:"ATP＝エネルギーの通貨。充電（合成）と放電（使用）を繰り返す。"},
  {title:"細胞とミトコンドリア", body:"細胞の中では、解糖系が細胞質基質で、残りの工程がミトコンドリアで進みます。ミトコンドリアは外膜・内膜（クリステ）・マトリックスの構造を持ち、内膜に複合体I〜Vが並んでいます。", point:"下処理は細胞質、本工場はミトコンドリア。", tab:"guide"},
  {title:"食べ物からATPまでの旅", body:"ごはんは消化されてグルコースになり、解糖系→PDHの関門→クエン酸回路→電子伝達系と進みます。脂肪やケトン体はアセチルCoAのところから合流します。", point:"燃料は違っても、アセチルCoAで合流する。"},
  {title:"解糖系と関門PDH", body:"解糖系は速いけれど、正味2 ATPしか作れません。ピルビン酸がミトコンドリアへ入り、PDH複合体という関門を通ると、大量生産のラインに乗ります。この関門にはビタミンB1などが関わります。", point:"解糖系は速さ、ミトコンドリアは量。", tab:"circuit"},
  {title:"クエン酸回路と電子伝達系", body:"クエン酸回路は燃料を酸化して電子をNADHなどに回収します。電子伝達系はその電子を酸素へ渡しながらH⁺を汲み上げ、落差でATP合成酵素を回します。グルコース1分子で合計約30〜32 ATPです。", point:"電子の流れ→H⁺の落差→回転→ATP。", tab:"circuit"},
  {title:"補因子と詰まりを触ってみる", body:"酵素には補因子という相棒が必要です。回路タブで補因子スイッチを切にすると、どこが渋滞してATPがどれだけ減るか、メーターで確かめられます。体感だけで不足は判断できない点もあわせて覚えてください。", point:"部品が欠けると、回路のどこかが渋滞する。", tab:"circuit"}
];

var guideSel = {mito:"matrix", cell:"mito", term:"ATP"};

function renderMetaphor(){
  var m = METAPHORS[state.metaphor] || METAPHORS.plain;
  Array.prototype.forEach.call($("metaphorToggle").querySelectorAll("button"), function(b){
    b.classList.toggle("is-active", b.getAttribute("data-metaphor")===state.metaphor);
  });
  $("atpIntro").innerHTML = '<ol class="atp-lines">' + m.atp.map(function(line){
    return '<li>'+esc(line)+'</li>';
  }).join("") + '</ol>';
  $("metaphorView").innerHTML =
    '<div class="metaphor-rows">' +
    '<div class="metaphor-row"><h3>ミトコンドリアの役割</h3><p>'+esc(m.mito)+'</p></div>' +
    '<div class="metaphor-row"><h3>電子伝達系の仕組み</h3><p>'+esc(m.etc)+'</p></div>' +
    '<div class="metaphor-row"><h3>補因子の意味</h3><p>'+esc(m.cofactor)+'</p></div>' +
    '</div>' +
    (state.metaphor!=="plain" ? '<p class="note-text" style="margin-top:8px">比喩はイメージをつかむための例えです。正確な数値や仕組みは「通常」表示と回路タブで確認できます。</p>' : '');
}
function renderCourse(){
  var idx = Math.max(0, Math.min(COURSE.length-1, state.course.index||0));
  state.course.index = idx;
  var lesson = COURSE[idx];
  $("courseScore").textContent = state.course.done ? "修了" : ("第"+(idx+1)+"回 / 全"+COURSE.length+"回");
  var progress = COURSE.map(function(_,i){
    var cls = (state.course.done || i < idx) ? "done" : (i===idx ? "current" : "");
    return '<i class="'+cls+'"></i>';
  }).join("");
  $("courseView").innerHTML =
    '<div class="quiz-progress course-progress">'+progress+'</div>' +
    '<div class="quiz-qnum">第'+(idx+1)+'回</div>' +
    '<p class="quiz-question">'+esc(lesson.title)+'</p>' +
    '<p class="course-body">'+esc(lesson.body)+'</p>' +
    '<div class="course-point"><span class="mono">覚える1行</span>'+esc(lesson.point)+'</div>' +
    (lesson.tab ? '<button type="button" class="mini-btn mono course-jump" data-course-tab="'+lesson.tab+'">関連する画面を見る</button>' : '') +
    '<div class="course-nav">' +
      '<button type="button" class="mini-btn mono" id="coursePrev"'+(idx===0?" disabled":"")+'>前へ</button>' +
      (idx < COURSE.length-1
        ? '<button type="button" class="quiz-next course-next" id="courseNext">次へ</button>'
        : '<button type="button" class="quiz-next course-next" id="courseFinish">'+(state.course.done?"修了済み（最初から読む）":"修了する")+'</button>') +
    '</div>';
  var prev = $("coursePrev"), next = $("courseNext"), fin = $("courseFinish");
  if(prev) prev.addEventListener("click", function(){ state.course.index = idx-1; save(); renderCourse(); });
  if(next) next.addEventListener("click", function(){ state.course.index = idx+1; save(); renderCourse(); });
  if(fin) fin.addEventListener("click", function(){
    if(state.course.done){ state.course.done = false; state.course.index = 0; }
    else state.course.done = true;
    save(); renderCourse();
  });
  Array.prototype.forEach.call($("courseView").querySelectorAll("[data-course-tab]"), function(btn){
    btn.addEventListener("click", function(){ switchTab(btn.getAttribute("data-course-tab")); });
  });
}
function mitoSvg(){
  var sel = guideSel.mito;
  function cls(id){ return "guide-part"+(sel===id?" is-selected":""); }
  var complexes = [["c1","I",92],["c2","II",136],["c3","III",180],["c4","IV",224],["c5","V",268]];
  var blocks = complexes.map(function(c){
    return '<g class="'+cls(c[0])+'" data-mito-part="'+c[0]+'" tabindex="0" role="button" aria-label="複合体'+c[1]+'">' +
      '<rect class="hit" x="'+(c[2]-21)+'" y="212" width="42" height="52" rx="6"/>' +
      '<rect class="complex'+(c[0]==="c5"?" accent":"")+'" x="'+(c[2]-15)+'" y="222" width="30" height="24" rx="4"/>' +
      '<text class="complex-label" x="'+c[2]+'" y="238" text-anchor="middle">'+c[1]+'</text></g>';
  }).join("");
  return '<svg viewBox="0 0 360 300" role="img" aria-label="ミトコンドリア断面図">' +
    '<ellipse class="mito-outer" cx="180" cy="158" rx="166" ry="108"/>' +
    '<g class="'+cls("outer")+'" data-mito-part="outer" tabindex="0" role="button" aria-label="外膜"><ellipse class="hit-ring" cx="180" cy="158" rx="166" ry="108"/></g>' +
    '<ellipse class="mito-inner" cx="180" cy="158" rx="148" ry="90"/>' +
    '<path class="cristae" d="M52 128 q18 -34 36 0 q18 34 36 0 q18 -34 36 0 q18 34 36 0 q18 -34 36 0 q18 34 36 0 q16 -30 32 -4"/>' +
    '<path class="cristae" d="M70 196 q16 -26 32 0 q16 26 32 0 q16 -26 32 0 q16 26 32 0 q16 -26 32 0 q14 22 28 2"/>' +
    '<g class="'+cls("inner")+'" data-mito-part="inner" tabindex="0" role="button" aria-label="内膜（クリステ）"><ellipse class="hit-ring" cx="180" cy="158" rx="148" ry="90"/></g>' +
    '<g class="'+cls("ims")+'" data-mito-part="ims" tabindex="0" role="button" aria-label="膜間腔"><ellipse class="hit-ring" cx="180" cy="158" rx="157" ry="99"/></g>' +
    '<g class="'+cls("matrix")+'" data-mito-part="matrix" tabindex="0" role="button" aria-label="マトリックス"><ellipse class="hit" cx="180" cy="158" rx="104" ry="52"/></g>' +
    '<circle class="mtdna" cx="104" cy="158" r="13"/><text class="guide-label small" x="104" y="162" text-anchor="middle">mtDNA</text>' +
    '<text class="guide-label" x="180" y="150" text-anchor="middle">マトリックス</text>' +
    '<text class="guide-label small" x="180" y="168" text-anchor="middle">PDH・クエン酸回路</text>' +
    '<text class="guide-label" x="40" y="34">外膜</text>' +
    '<path class="leader" d="M52 40 L66 62"/>' +
    '<text class="guide-label" x="286" y="34">膜間腔（H⁺）</text>' +
    '<path class="leader" d="M300 40 L292 64"/>' +
    '<text class="guide-label" x="262" y="104">内膜（クリステ）</text>' +
    '<path class="leader" d="M292 108 L286 122"/>' +
    '<text class="guide-label small" x="180" y="288" text-anchor="middle">複合体I〜V（内膜）／ V＝ATP合成酵素</text>' +
    blocks +
    '</svg>';
}
function cellSvg(){
  var sel = guideSel.cell;
  function cls(id){ return "guide-part"+(sel===id?" is-selected":""); }
  function mito(x,y,r,rot){
    return '<g transform="translate('+x+' '+y+') rotate('+rot+')">' +
      '<ellipse class="cell-mito" cx="0" cy="0" rx="'+r+'" ry="'+(r*0.55)+'"/>' +
      '<path class="cell-mito-wave" d="M'+(-r*0.7)+' 0 q'+(r*0.35)+' '+(-r*0.45)+' '+(r*0.7)+' 0 q'+(r*0.35)+' '+(r*0.45)+' '+(r*0.7)+' 0"/></g>';
  }
  return '<svg viewBox="0 0 360 300" role="img" aria-label="細胞の中の位置図">' +
    '<ellipse class="cell-body" cx="180" cy="152" rx="166" ry="122"/>' +
    '<g class="'+cls("cytosol")+'" data-cell-part="cytosol" tabindex="0" role="button" aria-label="細胞質基質"><ellipse class="hit" cx="180" cy="152" rx="158" ry="114"/></g>' +
    '<g class="'+cls("membrane")+'" data-cell-part="membrane" tabindex="0" role="button" aria-label="細胞膜"><ellipse class="hit-ring" cx="180" cy="152" rx="166" ry="122"/></g>' +
    '<g class="'+cls("nucleus")+'" data-cell-part="nucleus" tabindex="0" role="button" aria-label="核">' +
      '<circle class="hit" cx="138" cy="140" r="56"/><circle class="cell-nucleus" cx="138" cy="140" r="48"/>' +
      '<circle class="cell-nucleolus" cx="138" cy="140" r="15"/>' +
      '<text class="guide-label" x="138" y="196" text-anchor="middle">核</text></g>' +
    '<g class="'+cls("mito")+'" data-cell-part="mito" tabindex="0" role="button" aria-label="ミトコンドリア">' +
      mito(262,96,34,-18) + mito(282,176,30,24) + mito(96,232,28,10) + mito(216,238,26,-8) +
      '<text class="guide-label" x="262" y="62" text-anchor="middle">ミトコンドリア</text></g>' +
    '<text class="guide-label" x="36" y="36">細胞膜</text>' +
    '<path class="leader" d="M52 42 L66 58"/>' +
    '<text class="guide-label" x="180" y="292" text-anchor="middle">細胞質基質（解糖系の場所）</text>' +
    '</svg>';
}
function partDetail(el, part){
  el.innerHTML = '<div class="part-name">'+esc(part.name)+'</div><p>'+esc(part.text)+'</p>';
}
function renderGuideParts(){
  $("mitoDiagram").innerHTML = mitoSvg();
  $("cellDiagram").innerHTML = cellSvg();
  $("mitoChips").innerHTML = MITO_PARTS.map(function(p){
    return '<button type="button" class="cf-nav-chip'+(guideSel.mito===p.id?" is-active":"")+'" data-mito-chip="'+p.id+'">'+esc(p.name)+'</button>';
  }).join("");
  $("cellChips").innerHTML = CELL_PARTS.map(function(p){
    return '<button type="button" class="cf-nav-chip'+(guideSel.cell===p.id?" is-active":"")+'" data-cell-chip="'+p.id+'">'+esc(p.name)+'</button>';
  }).join("");
  partDetail($("mitoPartDetail"), MITO_PARTS.filter(function(p){return p.id===guideSel.mito;})[0]);
  partDetail($("cellPartDetail"), CELL_PARTS.filter(function(p){return p.id===guideSel.cell;})[0]);
  function bind(attr, key){
    Array.prototype.forEach.call(document.querySelectorAll("["+attr+"]"), function(el){
      function pick(){ guideSel[key] = el.getAttribute(attr); renderGuideParts(); }
      el.addEventListener("click", pick);
      el.addEventListener("keydown", function(e){
        if(e.key==="Enter" || e.key===" "){ e.preventDefault(); pick(); }
      });
    });
  }
  bind("data-mito-part","mito"); bind("data-mito-chip","mito");
  bind("data-cell-part","cell"); bind("data-cell-chip","cell");
}
function renderJourney(){
  $("journeyView").innerHTML = '<div class="route">' + JOURNEY.map(function(s,i){
    var arrow = i<JOURNEY.length-1 ? '<div class="route-arrow'+(i===3?" hot":"")+'">↓</div>' : '';
    return '<div class="route-box"><div><div class="rb-name">'+esc(s.name)+'</div>' +
      '<div class="rb-sub">'+esc(s.sub)+'</div></div>' +
      '<div class="rb-yield">'+esc(s.yield)+'</div></div>' + arrow;
  }).join("") + '</div>' +
  '<p class="note-text">脂肪酸やケトン体はアセチルCoAのところから合流し、解糖系とPDHの関門を通りません（経路タブ参照）。</p>';
}
function renderNumbers(){
  $("numbersView").innerHTML = '<div class="stat-grid">' + NUMBERS.map(function(n){
    return '<div class="stat-card"><div class="stat-value mono">'+esc(n.value)+'</div>' +
      '<div class="stat-label">'+esc(n.label)+'</div>' +
      '<div class="stat-note">'+esc(n.note)+'</div></div>';
  }).join("") + '</div>';
}
function renderGlossary(){
  $("glossaryChips").innerHTML = GLOSSARY.map(function(g){
    return '<button type="button" class="cf-nav-chip'+(guideSel.term===g.term?" is-active":"")+'" data-term="'+esc(g.term)+'">'+esc(g.term)+'</button>';
  }).join("");
  var g = GLOSSARY.filter(function(x){return x.term===guideSel.term;})[0] || GLOSSARY[0];
  partDetail($("glossaryDetail"), {name:g.term, text:g.text});
  Array.prototype.forEach.call($("glossaryChips").querySelectorAll("[data-term]"), function(btn){
    btn.addEventListener("click", function(){ guideSel.term = btn.getAttribute("data-term"); renderGlossary(); });
  });
}
function renderGuide(){
  renderMetaphor(); renderCourse(); renderGuideParts();
  renderJourney(); renderNumbers(); renderGlossary();
}

/* ---------- Tabs ---------- */
var tabScroll = {};
function switchTab(tab){
  tabScroll[state.tab] = window.scrollY || 0;
  state.tab = tab;
  ["guide","circuit","cofactors","pathways","lab"].forEach(function(t){
    $("panel-"+t).hidden = t !== tab;
  });
  Array.prototype.forEach.call(document.querySelectorAll(".tab-btn"), function(b){
    b.classList.toggle("is-active", b.getAttribute("data-tab")===tab);
  });
  window.scrollTo(0, tabScroll[tab] || 0);
}

/* ---------- Wire up ---------- */
Array.prototype.forEach.call(document.querySelectorAll(".tab-btn"), function(b){
  b.addEventListener("click", function(){ switchTab(b.getAttribute("data-tab")); });
});
$("phaseTabs").addEventListener("click", function(e){
  var btn = e.target.closest("[data-phase]");
  if(!btn) return;
  state.phase = btn.getAttribute("data-phase"); save();
  renderPhaseTabs(); renderDiagram();
});
$("resolutionToggle").addEventListener("click", function(e){
  var btn = e.target.closest("[data-res]");
  if(!btn) return;
  state.resolution = btn.getAttribute("data-res"); save();
  renderResolution(); renderDiagram();
});
$("cofactorAllOn").addEventListener("click", function(){
  for(var k in state.cofactors) state.cofactors[k] = true;
  save(); refreshSimulation();
});
$("fuelToggle").addEventListener("click", function(e){
  var btn = e.target.closest("[data-fuel]");
  if(!btn) return;
  state.fuel = btn.getAttribute("data-fuel");
  state.fuelMix = state.fuel==="lipid" ? 85 : 15;
  save(); renderFuel(); renderPathwaySliders();
});
$("quizReset").addEventListener("click", function(){
  state.quiz = {index:0, answers:[], finished:false, best:null, plays:0};
  save(); renderQuiz();
});
$("metaphorToggle").addEventListener("click", function(e){
  var btn = e.target.closest("[data-metaphor]");
  if(!btn) return;
  state.metaphor = btn.getAttribute("data-metaphor"); save(); renderMetaphor();
});
$("animToggle").addEventListener("click", function(){
  state.anim = !state.anim; save(); applyAnim();
});
$("fuelMixSlider").addEventListener("input", onSliderInput);
$("loadSlider").addEventListener("input", onSliderInput);
$("exportJson").addEventListener("click", exportJson);
$("importJsonBtn").addEventListener("click", function(){ $("importJsonFile").click(); });
$("importJsonFile").addEventListener("change", function(e){
  if(e.target.files && e.target.files[0]) importJson(e.target.files[0]);
  e.target.value = "";
});
$("sheetClose").addEventListener("click", closeDetail);
$("sheetCloseTop").addEventListener("click", closeDetail);
$("sheetBackdrop").addEventListener("click", closeDetail);
document.addEventListener("keydown", function(e){
  if(e.key==="Escape" && !$("detailSheet").hidden) closeDetail();
});

/* ---------- Init ---------- */
renderResolution();
renderSymptoms();
refreshSimulation();
renderFuel();
renderPresets();
renderPathwaySliders();
renderQuiz();
renderGuide();
applyAnim();
switchTab("circuit");

if("serviceWorker" in navigator){
  window.addEventListener("load", function(){
    navigator.serviceWorker.register("./sw.js").catch(function(){});
  });
}
})();
