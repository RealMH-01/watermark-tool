/**
 * WatermarkPro v2 — Pure front-end image watermark tool
 * All processing runs locally in the browser.
 */
(function () {
  'use strict';

  /* ============================== STATE ============================== */
  var PRESETS = {
    subtle:      { wmType:'text', textSource:'custom', customText:'WatermarkPro', fontFamily:'sans-serif', fontWeight:'normal', fontItalic:false, fontSize:36, adaptiveSize:true, enableStroke:false, color:'#ffffff', opacity:18, position:'tile', rotation:-30, spacing:160, logoSize:15 },
    bold:        { wmType:'text', textSource:'custom', customText:'SAMPLE', fontFamily:'sans-serif', fontWeight:'900', fontItalic:false, fontSize:120, adaptiveSize:false, enableStroke:true, color:'#ff4444', opacity:50, position:'center', rotation:0, spacing:120, logoSize:15 },
    corner:      { wmType:'text', textSource:'custom', customText:'© WatermarkPro', fontFamily:'sans-serif', fontWeight:'normal', fontItalic:false, fontSize:24, adaptiveSize:true, enableStroke:false, color:'#ffffff', opacity:40, position:'bottom-right', rotation:0, spacing:120, logoSize:15 },
    'logo-center':{ wmType:'image', textSource:'custom', customText:'WatermarkPro', fontFamily:'sans-serif', fontWeight:'bold', fontItalic:false, fontSize:48, adaptiveSize:false, enableStroke:false, color:'#ffffff', opacity:30, position:'center', rotation:0, spacing:160, logoSize:20 }
  };

  var DEFAULTS = {
    wmType:'text', textSource:'custom', customText:'WatermarkPro',
    fontFamily:'sans-serif', fontWeight:'bold', fontItalic:false,
    fontSize:48, adaptiveSize:false, enableStroke:false,
    color:'#ffffff', opacity:30, position:'center', rotation:-30,
    spacing:120, logoSize:15,
    outputFormat:'auto', outputQuality:92
  };

  var S; // settings reference
  try { S = JSON.parse(localStorage.getItem('wmp_settings')); } catch(e){}
  if (!S || typeof S !== 'object') S = {};
  for (var k in DEFAULTS) { if (!(k in S)) S[k] = DEFAULTS[k]; }

  var images = [];   // {file,name,url,img,w,h,thumb}
  var activeIdx = 0;
  var logoImg = null; // Image object for logo watermark
  var zoom = 0;       // 0 = fit
  var panX = 0, panY = 0;
  var THUMB_MAX = 1600; // preview uses thumbnail for large images

  /* ============================== DOM ============================== */
  var D = {};
  function id(s){ return document.getElementById(s); }

  function resolveDom(){
    var ids = [
      'uploadSection','uploadArea','fileInput','addMoreInput','logoInput',
      'workspace','imageList','imgCount','addMoreBtn','clearAllBtn',
      'wmTypeGroup','txtSrcGroup','textSettings','imageSettings',
      'customTextFg','wmText','fontFamily','fontWeight','fontItalic',
      'fontSize','fontSizeVal','adaptiveSize','enableStroke',
      'pickLogoBtn','logoPreview','logoPreviewImg','removeLogo','logoSize','logoSizeVal',
      'wmColor','colorPresets','opacity','opacityVal',
      'posGrid','rotation','rotVal','spacingFg','spacing','spacingVal',
      'outputFormat','outputQuality','qualityVal','presetSelect',
      'cvs','cvsOriginal','previewViewport','previewInner','previewEmpty',
      'compareToggle','compareSlider',
      'prevImg','nextImg','previewIdx','zoomIn','zoomOut','zoomFit','zoomVal',
      'actionBar','actionInfo','dlCurrent','dlAll','dlCount',
      'progressWrap','progressFill','progressTxt','toastBox'
    ];
    for (var i=0;i<ids.length;i++) D[ids[i]] = id(ids[i]);
    var missing = ids.filter(function(x){ return !D[x]; });
    if (missing.length) console.error('[WMP] Missing DOM:', missing.join(', '));
  }

  /* ============================== TOAST ============================== */
  function toast(msg, type){
    var el = document.createElement('div');
    el.className = 'toast toast-' + (type||'info');
    el.textContent = msg;
    D.toastBox.appendChild(el);
    setTimeout(function(){ if(el.parentNode) el.remove(); }, 3000);
  }

  /* ============================== HELPERS ============================== */
  function hexRgba(hex,a){ hex=hex.replace('#',''); return 'rgba('+parseInt(hex.substr(0,2),16)+','+parseInt(hex.substr(2,2),16)+','+parseInt(hex.substr(4,2),16)+','+a+')'; }
  function invertHex(hex){ hex=hex.replace('#',''); return '#'+(255-parseInt(hex.substr(0,2),16)).toString(16).padStart(2,'0')+(255-parseInt(hex.substr(2,2),16)).toString(16).padStart(2,'0')+(255-parseInt(hex.substr(4,2),16)).toString(16).padStart(2,'0'); }
  function fmtSize(b){ return b<1024?b+'B':b<1048576?(b/1024).toFixed(1)+'KB':(b/1048576).toFixed(1)+'MB'; }
  function escHtml(s){ var d=document.createElement('div'); d.appendChild(document.createTextNode(s)); return d.innerHTML; }
  function addSuffix(n,sfx){ var d=n.lastIndexOf('.'); return d<0?n+sfx:n.substring(0,d)+sfx+n.substring(d); }
  function clamp(v,lo,hi){ return Math.max(lo,Math.min(hi,v)); }

  /* ============================== FILE HANDLING ============================== */
  function isImg(f){
    if (/^image\/(jpeg|png|webp)/.test(f.type)) return true;
    var ext = (f.name||'').split('.').pop().toLowerCase();
    return ['jpg','jpeg','png','webp'].indexOf(ext)>=0;
  }

  function makeThumbnail(img, maxDim){
    // returns {canvas, w, h} scaled down if needed
    var w=img.naturalWidth, h=img.naturalHeight;
    if (w<=maxDim && h<=maxDim) return {canvas:null, w:w, h:h};
    var scale = maxDim / Math.max(w,h);
    var tw = Math.round(w*scale), th = Math.round(h*scale);
    var c = document.createElement('canvas'); c.width=tw; c.height=th;
    c.getContext('2d').drawImage(img,0,0,tw,th);
    var ti = new Image(); ti.src = c.toDataURL('image/jpeg',0.85);
    return {canvas:c, img:ti, w:tw, h:th};
  }

  function loadImageFile(file){
    return new Promise(function(resolve,reject){
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function(){
        var thumb = makeThumbnail(img, THUMB_MAX);
        resolve({ file:file, name:file.name, url:url, img:img, w:img.naturalWidth, h:img.naturalHeight, thumb:thumb });
      };
      img.onerror = function(){ URL.revokeObjectURL(url); reject(new Error(file.name)); };
      img.src = url;
    });
  }

  function handleFiles(fl){
    var arr=[], inv=0;
    for (var i=0;i<fl.length;i++){
      if (!isImg(fl[i]) || fl[i].size>50*1048576) { inv++; continue; }
      arr.push(fl[i]);
    }
    if (inv) toast(inv+' 个文件不支持或过大','error');
    if (!arr.length) return;
    var wrapped = arr.map(function(f,i){
      return loadImageFile(f).then(function(item){ return {ok:true,item:item}; })
        .catch(function(){ toast('无法加载: '+arr[i].name,'error'); return {ok:false}; });
    });
    Promise.all(wrapped).then(function(res){
      var added=0;
      res.forEach(function(r){ if(r.ok){ images.push(r.item); added++; } });
      if (added){ toast('已加载 '+added+' 张图片','success'); onImagesChanged(); }
    });
  }

  /* ============================== IMAGE LIST ============================== */
  function onImagesChanged(){
    var n = images.length;
    if (!n){
      D.uploadSection.style.display = '';
      D.workspace.style.display = 'none';
      D.actionBar.style.display = 'none';
      return;
    }
    D.uploadSection.style.display = 'none';
    D.workspace.style.display = '';
    D.actionBar.style.display = '';
    activeIdx = clamp(activeIdx,0,n-1);
    renderList(); renderPreview(); updateBar();
  }

  function renderList(){
    D.imageList.innerHTML = '';
    images.forEach(function(item,i){
      var el = document.createElement('div');
      el.className = 'img-item'+(i===activeIdx?' active':'');
      el.innerHTML = '<img class="img-thumb" src="'+item.url+'" alt="'+escHtml(item.name)+'">'
        +'<div class="img-info"><div class="img-name" title="'+escHtml(item.name)+'">'+escHtml(item.name)+'</div>'
        +'<div class="img-meta">'+item.w+'×'+item.h+' · '+fmtSize(item.file.size)+'</div></div>'
        +'<button class="img-rm" title="移除">✕</button>';
      (function(idx){
        el.addEventListener('click',function(e){
          if (e.target.classList.contains('img-rm')) return;
          activeIdx=idx; renderList(); renderPreview(); updateBar();
        });
        el.querySelector('.img-rm').addEventListener('click',function(e){
          e.stopPropagation();
          URL.revokeObjectURL(images[idx].url);
          images.splice(idx,1);
          onImagesChanged();
        });
      })(i);
      D.imageList.appendChild(el);
    });
    D.imgCount.textContent = images.length;
  }

  function updateBar(){
    var n=images.length;
    D.actionInfo.textContent = '已加载 '+n+' 张图片，当前第 '+(activeIdx+1)+' 张';
    D.dlCount.textContent = n;
    D.previewIdx.textContent = (activeIdx+1)+'/'+n;
    D.prevImg.disabled = activeIdx<=0;
    D.nextImg.disabled = activeIdx>=n-1;
  }

  /* ============================== SETTINGS SYNC ============================== */
  function saveSettings(){ try{ localStorage.setItem('wmp_settings',JSON.stringify(S)); }catch(e){} }

  function syncUI(){
    // Segmented buttons
    setSegActive(D.wmTypeGroup, S.wmType);
    setSegActive(D.txtSrcGroup, S.textSource);
    D.textSettings.style.display = S.wmType==='text'?'':'none';
    D.imageSettings.style.display = S.wmType==='image'?'':'none';
    D.customTextFg.style.display = S.textSource==='custom'?'':'none';
    D.wmText.value = S.customText;
    D.fontFamily.value = S.fontFamily;
    D.fontWeight.value = S.fontWeight;
    D.fontItalic.checked = S.fontItalic;
    D.fontSize.value = S.fontSize; D.fontSizeVal.textContent = S.fontSize+'px';
    D.adaptiveSize.checked = S.adaptiveSize;
    D.enableStroke.checked = S.enableStroke;
    D.wmColor.value = S.color;
    syncColorSwatches();
    D.opacity.value = S.opacity; D.opacityVal.textContent = S.opacity+'%';
    setGridActive(S.position);
    D.rotation.value = S.rotation; D.rotVal.textContent = S.rotation+'°';
    D.spacingFg.style.display = S.position==='tile'?'':'none';
    D.spacing.value = S.spacing; D.spacingVal.textContent = S.spacing+'px';
    D.logoSize.value = S.logoSize; D.logoSizeVal.textContent = S.logoSize+'%';
    D.outputFormat.value = S.outputFormat;
    D.outputQuality.value = S.outputQuality; D.qualityVal.textContent = S.outputQuality+'%';
    D.presetSelect.value = '';
  }

  function setSegActive(container, val){
    var btns = container.querySelectorAll('.seg');
    for (var i=0;i<btns.length;i++) btns[i].classList.toggle('active', btns[i].getAttribute('data-val')===val);
  }
  function setGridActive(val){
    var btns = D.posGrid.querySelectorAll('.pg');
    for (var i=0;i<btns.length;i++) btns[i].classList.toggle('active', btns[i].getAttribute('data-p')===val);
  }
  function syncColorSwatches(){
    var all = D.colorPresets.querySelectorAll('.csw');
    for (var i=0;i<all.length;i++) all[i].classList.toggle('active', all[i].getAttribute('data-c')===S.color);
  }

  /* ============================== WATERMARK RENDERING ============================== */
  function getWmText(item){
    if (S.textSource==='filename') return item.name.replace(/\.[^.]+$/,'');
    return S.customText || 'Watermark';
  }

  function computeFontSize(imgW, imgH){
    if (S.adaptiveSize){
      var shortSide = Math.min(imgW, imgH);
      return Math.max(12, Math.round(shortSide * 0.03));
    }
    return S.fontSize;
  }

  function buildFont(fontSize){
    var style = S.fontItalic ? 'italic ' : '';
    return style + S.fontWeight + ' ' + fontSize + 'px ' + S.fontFamily;
  }

  function applyWatermark(canvas, ctx, imgEl, item, useThumb){
    var src = useThumb && item.thumb.canvas ? item.thumb : item;
    var w = canvas.width, h = canvas.height;
    ctx.drawImage(useThumb && item.thumb.canvas ? item.thumb.canvas : imgEl, 0, 0, w, h);

    if (S.wmType === 'image') {
      drawImageWatermark(ctx, w, h);
    } else {
      var text = getWmText(item);
      var lines = text.split('\n');
      var fs = computeFontSize(w, h);
      ctx.font = buildFont(fs);
      ctx.fillStyle = hexRgba(S.color, S.opacity/100);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (S.enableStroke){
        ctx.strokeStyle = hexRgba(invertHex(S.color), S.opacity/100*0.5);
        ctx.lineWidth = Math.max(1, fs/18);
      }
      if (S.position === 'tile') drawTile(ctx, lines, w, h, fs);
      else drawSingle(ctx, lines, w, h, fs);
    }
  }

  function drawSingle(ctx, lines, w, h, fs){
    var lineH = fs * 1.3;
    var totalH = lines.length * lineH;
    var maxW = 0;
    lines.forEach(function(l){ var m=ctx.measureText(l).width; if(m>maxW) maxW=m; });
    var pad = fs * 0.8;
    var pos = S.position;
    var cx, cy;
    if (pos.indexOf('left')>=0) cx = pad + maxW/2;
    else if (pos.indexOf('right')>=0) cx = w - pad - maxW/2;
    else cx = w/2;
    if (pos.indexOf('top')===0) cy = pad + totalH/2;
    else if (pos.indexOf('bottom')===0) cy = h - pad - totalH/2;
    else cy = h/2;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(S.rotation * Math.PI / 180);
    var startY = -(totalH/2) + lineH/2;
    lines.forEach(function(l, i){
      var y = startY + i * lineH;
      if (S.enableStroke) ctx.strokeText(l, 0, y);
      ctx.fillText(l, 0, y);
    });
    ctx.restore();
  }

  function drawTile(ctx, lines, w, h, fs){
    var lineH = fs * 1.3;
    var totalH = lines.length * lineH;
    var maxW = 0;
    lines.forEach(function(l){ var m=ctx.measureText(l).width; if(m>maxW) maxW=m; });
    var stepX = maxW + S.spacing;
    var stepY = totalH + S.spacing;
    var diag = Math.sqrt(w*w+h*h);
    ctx.save();
    ctx.translate(w/2, h/2);
    ctx.rotate(S.rotation * Math.PI / 180);
    ctx.translate(-w/2, -h/2);
    for (var yy = -diag/2; yy < h+diag/2; yy += stepY){
      for (var xx = -diag/2; xx < w+diag/2; xx += stepX){
        var startLY = -(totalH/2) + lineH/2;
        lines.forEach(function(l, li){
          var ly = yy + startLY + li * lineH;
          if (S.enableStroke) ctx.strokeText(l, xx, ly);
          ctx.fillText(l, xx, ly);
        });
      }
    }
    ctx.restore();
  }

  function drawImageWatermark(ctx, w, h){
    if (!logoImg) return;
    var logoW = logoImg.naturalWidth, logoH = logoImg.naturalHeight;
    var targetW = w * S.logoSize / 100;
    var scale = targetW / logoW;
    var drawW = targetW, drawH = logoH * scale;
    ctx.globalAlpha = S.opacity / 100;

    if (S.position === 'tile'){
      var stepX = drawW + S.spacing;
      var stepY = drawH + S.spacing;
      var diag = Math.sqrt(w*w+h*h);
      ctx.save();
      ctx.translate(w/2, h/2);
      ctx.rotate(S.rotation * Math.PI / 180);
      ctx.translate(-w/2, -h/2);
      for (var yy = -diag/2; yy < h+diag/2; yy += stepY){
        for (var xx = -diag/2; xx < w+diag/2; xx += stepX){
          ctx.drawImage(logoImg, xx - drawW/2, yy - drawH/2, drawW, drawH);
        }
      }
      ctx.restore();
    } else {
      var pad = Math.min(w,h)*0.03;
      var pos = S.position;
      var dx, dy;
      if (pos.indexOf('left')>=0) dx = pad;
      else if (pos.indexOf('right')>=0) dx = w - pad - drawW;
      else dx = (w - drawW)/2;
      if (pos.indexOf('top')===0) dy = pad;
      else if (pos.indexOf('bottom')===0) dy = h - pad - drawH;
      else dy = (h - drawH)/2;
      ctx.save();
      ctx.translate(dx + drawW/2, dy + drawH/2);
      ctx.rotate(S.rotation * Math.PI / 180);
      ctx.drawImage(logoImg, -drawW/2, -drawH/2, drawW, drawH);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  /* ============================== PREVIEW ============================== */
  function renderPreview(){
    if (!images.length){ D.previewEmpty.style.display=''; D.cvs.style.display='none'; D.cvsOriginal.style.display='none'; return; }
    D.previewEmpty.style.display='none';
    D.cvs.style.display='';

    var item = images[activeIdx];
    if (!item) return;
    var useThumb = (item.w > THUMB_MAX || item.h > THUMB_MAX);
    var pw = useThumb && item.thumb.canvas ? item.thumb.w : item.w;
    var ph = useThumb && item.thumb.canvas ? item.thumb.h : item.h;

    var cvs = D.cvs, ctx = cvs.getContext('2d');
    cvs.width = pw; cvs.height = ph;
    applyWatermark(cvs, ctx, item.img, item, useThumb);

    // Original canvas for compare
    var cO = D.cvsOriginal, ctxO = cO.getContext('2d');
    cO.width = pw; cO.height = ph;
    ctxO.drawImage(useThumb && item.thumb.canvas ? item.thumb.canvas : item.img, 0, 0, pw, ph);

    applyZoom();
    updateCompare();
  }

  /* ============================== ZOOM & PAN ============================== */
  function getFitScale(){
    var vp = D.previewViewport;
    var cw = D.cvs.width, ch = D.cvs.height;
    if (!cw || !ch) return 1;
    var vw = vp.clientWidth - 32, vh = vp.clientHeight - 32;
    return Math.min(1, vw/cw, vh/ch);
  }

  function getEffectiveZoom(){
    return zoom === 0 ? getFitScale() : zoom;
  }

  function applyZoom(){
    var z = getEffectiveZoom();
    var inner = D.previewInner;
    var cw = D.cvs.width * z, ch = D.cvs.height * z;
    inner.style.width = cw + 'px';
    inner.style.height = ch + 'px';
    inner.style.transform = 'translate('+panX+'px,'+panY+'px)';
    D.cvs.style.width = cw+'px'; D.cvs.style.height = ch+'px';
    D.cvsOriginal.style.width = cw+'px'; D.cvsOriginal.style.height = ch+'px';

    // center in viewport
    var vp = D.previewViewport;
    var ox = Math.max(0, (vp.clientWidth - cw)/2);
    var oy = Math.max(0, (vp.clientHeight - ch)/2);
    inner.style.left = ox+'px'; inner.style.top = oy+'px';

    D.zoomVal.textContent = zoom===0 ? '适应' : Math.round(z*100)+'%';
  }

  function resetPan(){ panX=0; panY=0; }
  function zoomTo(level){ zoom=level; resetPan(); applyZoom(); }

  /* ============================== COMPARE SLIDER ============================== */
  var comparing = false;
  function updateCompare(){
    var on = D.compareToggle.checked;
    D.compareSlider.style.display = on?'':'none';
    D.cvsOriginal.style.display = on?'':'none';
    if (on){
      comparing = true;
      var z = getEffectiveZoom();
      var totalW = D.cvs.width * z;
      var sliderX = parseFloat(D.compareSlider.style.left) || totalW/2;
      sliderX = clamp(sliderX, 0, totalW);
      D.compareSlider.style.left = sliderX+'px';
      // Clip original canvas to show left part
      D.cvsOriginal.style.position = 'absolute';
      D.cvsOriginal.style.left = '0'; D.cvsOriginal.style.top = '0';
      D.cvsOriginal.style.clipPath = 'inset(0 '+(totalW - sliderX)+'px 0 0)';
    } else {
      comparing = false;
      D.cvsOriginal.style.clipPath = '';
    }
  }

  function moveCompare(clientX){
    var rect = D.previewInner.getBoundingClientRect();
    var x = clamp(clientX - rect.left, 0, rect.width);
    D.compareSlider.style.left = x+'px';
    D.cvsOriginal.style.clipPath = 'inset(0 '+(rect.width - x)+'px 0 0)';
  }

  /* ============================== DOWNLOAD ============================== */
  function getOutputMime(item){
    if (S.outputFormat !== 'auto') return S.outputFormat;
    var ext = item.name.split('.').pop().toLowerCase();
    if (ext==='jpg'||ext==='jpeg') return 'image/jpeg';
    if (ext==='webp') return 'image/webp';
    return 'image/png';
  }
  function getOutputExt(mime){
    if (mime==='image/jpeg') return '.jpg';
    if (mime==='image/webp') return '.webp';
    return '.png';
  }

  function renderFull(item){
    var c = document.createElement('canvas');
    c.width = item.w; c.height = item.h;
    var ctx = c.getContext('2d');
    applyWatermark(c, ctx, item.img, item, false);
    return c;
  }

  function downloadOne(idx){
    var item = images[idx];
    var c = renderFull(item);
    var mime = getOutputMime(item);
    var q = S.outputQuality / 100;
    c.toBlob(function(blob){
      if (!blob){ toast('导出失败','error'); return; }
      var base = item.name.replace(/\.[^.]+$/,'');
      var name = base + '_watermark' + getOutputExt(mime);
      triggerDL(blob, name);
      toast('已下载: '+name,'success');
    }, mime, q);
  }

  function downloadAll(){
    var n = images.length;
    if (!n) return;
    if (n===1){ downloadOne(0); return; }
    D.progressWrap.style.display='';
    D.progressFill.style.width='0%';
    D.progressTxt.textContent='处理中 0/'+n;
    D.dlAll.disabled=true; D.dlCurrent.disabled=true;

    if (typeof JSZip==='undefined'){
      // fallback: individual downloads
      var i=0;
      (function next(){
        if (i>=n){ finishDL(n); return; }
        downloadOne(i);
        D.progressFill.style.width=((i+1)/n*100).toFixed(0)+'%';
        D.progressTxt.textContent='处理中 '+(i+1)+'/'+n;
        i++; setTimeout(next,400);
      })();
      return;
    }
    var zip = new JSZip();
    var processed=0;
    (function proc(i){
      if (i>=n){
        D.progressTxt.textContent='正在打包 ZIP…';
        zip.generateAsync({type:'blob'}).then(function(b){ triggerDL(b,'watermark_images.zip'); finishDL(n); });
        return;
      }
      var item=images[i], c=renderFull(item), mime=getOutputMime(item);
      c.toBlob(function(blob){
        var base=item.name.replace(/\.[^.]+$/,'');
        zip.file(base+'_watermark'+getOutputExt(mime), blob);
        processed++;
        D.progressFill.style.width=(processed/n*100).toFixed(0)+'%';
        D.progressTxt.textContent='处理中 '+processed+'/'+n;
        proc(i+1);
      }, mime, S.outputQuality/100);
    })(0);
  }

  function finishDL(n){
    D.progressFill.style.width='100%';
    D.progressTxt.textContent='完成！'+n+' 张';
    D.dlAll.disabled=false; D.dlCurrent.disabled=false;
    toast('已完成 '+n+' 张图片导出','success');
    setTimeout(function(){ D.progressWrap.style.display='none'; },2000);
  }

  function triggerDL(blob,name){
    var u=URL.createObjectURL(blob), a=document.createElement('a');
    a.href=u; a.download=name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function(){ URL.revokeObjectURL(u); },200);
  }

  /* ============================== EVENTS ============================== */
  function initEvents(){
    // Upload
    D.uploadArea.addEventListener('click', function(){ D.fileInput.click(); });
    D.fileInput.addEventListener('change', function(e){ if(e.target.files.length) handleFiles(e.target.files); e.target.value=''; });
    D.addMoreBtn.addEventListener('click', function(){ D.addMoreInput.click(); });
    D.addMoreInput.addEventListener('change', function(e){ if(e.target.files.length) handleFiles(e.target.files); e.target.value=''; });
    D.clearAllBtn.addEventListener('click', function(){ images.forEach(function(x){ URL.revokeObjectURL(x.url); }); images=[]; activeIdx=0; onImagesChanged(); toast('已清空','info'); });

    // Drag & drop
    ['dragenter','dragover'].forEach(function(ev){ D.uploadArea.addEventListener(ev,function(e){ e.preventDefault(); e.stopPropagation(); D.uploadArea.classList.add('drag-over'); }); });
    ['dragleave','drop'].forEach(function(ev){ D.uploadArea.addEventListener(ev,function(e){ e.preventDefault(); e.stopPropagation(); D.uploadArea.classList.remove('drag-over'); }); });
    D.uploadArea.addEventListener('drop',function(e){ if(e.dataTransfer&&e.dataTransfer.files.length) handleFiles(e.dataTransfer.files); });
    document.addEventListener('dragover',function(e){e.preventDefault();});
    document.addEventListener('drop',function(e){ e.preventDefault(); if(images.length>0&&e.dataTransfer&&e.dataTransfer.files.length) handleFiles(e.dataTransfer.files); });

    // Segmented buttons helper
    function bindSeg(container, key){
      container.addEventListener('click',function(e){
        var btn = e.target.closest('.seg'); if(!btn) return;
        S[key] = btn.getAttribute('data-val');
        saveSettings(); syncUI(); renderPreview();
      });
    }
    bindSeg(D.wmTypeGroup,'wmType');
    bindSeg(D.txtSrcGroup,'textSource');

    // Text inputs
    D.wmText.addEventListener('input',function(){ S.customText=D.wmText.value; saveSettings(); renderPreview(); });
    D.fontFamily.addEventListener('change',function(){ S.fontFamily=D.fontFamily.value; saveSettings(); renderPreview(); });
    D.fontWeight.addEventListener('change',function(){ S.fontWeight=D.fontWeight.value; saveSettings(); renderPreview(); });
    D.fontItalic.addEventListener('change',function(){ S.fontItalic=D.fontItalic.checked; saveSettings(); renderPreview(); });

    // Ranges
    function bindRange(el, key, display, suffix){
      el.addEventListener('input',function(){ S[key]=parseInt(el.value); display.textContent=el.value+suffix; saveSettings(); renderPreview(); });
    }
    bindRange(D.fontSize,'fontSize',D.fontSizeVal,'px');
    bindRange(D.opacity,'opacity',D.opacityVal,'%');
    bindRange(D.rotation,'rotation',D.rotVal,'°');
    bindRange(D.spacing,'spacing',D.spacingVal,'px');
    bindRange(D.logoSize,'logoSize',D.logoSizeVal,'%');
    bindRange(D.outputQuality,'outputQuality',D.qualityVal,'%');

    D.adaptiveSize.addEventListener('change',function(){ S.adaptiveSize=D.adaptiveSize.checked; saveSettings(); renderPreview(); });
    D.enableStroke.addEventListener('change',function(){ S.enableStroke=D.enableStroke.checked; saveSettings(); renderPreview(); });
    D.outputFormat.addEventListener('change',function(){ S.outputFormat=D.outputFormat.value; saveSettings(); });

    // Color
    D.wmColor.addEventListener('input',function(){ S.color=D.wmColor.value; syncColorSwatches(); saveSettings(); renderPreview(); });
    D.colorPresets.addEventListener('click',function(e){
      var sw=e.target.closest('.csw'); if(!sw) return;
      S.color=sw.getAttribute('data-c');
      D.wmColor.value=S.color; syncColorSwatches(); saveSettings(); renderPreview();
    });

    // Position grid
    D.posGrid.addEventListener('click',function(e){
      var btn=e.target.closest('.pg'); if(!btn) return;
      S.position=btn.getAttribute('data-p');
      setGridActive(S.position);
      D.spacingFg.style.display = S.position==='tile'?'':'none';
      saveSettings(); renderPreview();
    });

    // Logo
    D.pickLogoBtn.addEventListener('click',function(){ D.logoInput.click(); });
    D.logoInput.addEventListener('change',function(e){
      var f=e.target.files[0]; if(!f) return;
      var url=URL.createObjectURL(f);
      var img=new Image();
      img.onload=function(){
        logoImg=img;
        D.logoPreviewImg.src=url;
        D.logoPreview.style.display='';
        renderPreview();
      };
      img.onerror=function(){ toast('Logo 加载失败','error'); URL.revokeObjectURL(url); };
      img.src=url;
      e.target.value='';
    });
    D.removeLogo.addEventListener('click',function(){ logoImg=null; D.logoPreview.style.display='none'; renderPreview(); });

    // Presets
    D.presetSelect.addEventListener('change',function(){
      var key=D.presetSelect.value;
      if (!key || !PRESETS[key]) return;
      var p=PRESETS[key];
      for (var k in p) S[k]=p[k];
      saveSettings(); syncUI(); renderPreview();
      toast('已应用预设: '+D.presetSelect.options[D.presetSelect.selectedIndex].text,'success');
    });

    // Nav
    D.prevImg.addEventListener('click',function(){ if(activeIdx>0){ activeIdx--; renderList(); renderPreview(); updateBar(); resetPan(); } });
    D.nextImg.addEventListener('click',function(){ if(activeIdx<images.length-1){ activeIdx++; renderList(); renderPreview(); updateBar(); resetPan(); } });

    // Zoom
    D.zoomIn.addEventListener('click',function(){
      var cur = getEffectiveZoom();
      zoom = Math.min(5, cur * 1.3);
      resetPan(); applyZoom(); updateCompare();
    });
    D.zoomOut.addEventListener('click',function(){
      var cur = getEffectiveZoom();
      zoom = Math.max(0.05, cur / 1.3);
      resetPan(); applyZoom(); updateCompare();
    });
    D.zoomFit.addEventListener('click',function(){ zoomTo(0); updateCompare(); });

    // Mouse wheel zoom
    D.previewViewport.addEventListener('wheel',function(e){
      e.preventDefault();
      var cur = getEffectiveZoom();
      var factor = e.deltaY < 0 ? 1.12 : 1/1.12;
      zoom = clamp(cur*factor, 0.05, 5);
      applyZoom(); updateCompare();
    },{passive:false});

    // Pan with mouse drag
    var dragging=false, dragStartX, dragStartY, panStartX, panStartY;
    D.previewViewport.addEventListener('mousedown',function(e){
      if (e.button!==0) return;
      // If clicking on compare handle, skip pan
      if (comparing && e.target.closest('.compare-slider')) return;
      dragging=true; dragStartX=e.clientX; dragStartY=e.clientY;
      panStartX=panX; panStartY=panY;
    });
    window.addEventListener('mousemove',function(e){
      if (!dragging) return;
      panX = panStartX + (e.clientX - dragStartX);
      panY = panStartY + (e.clientY - dragStartY);
      applyZoom();
    });
    window.addEventListener('mouseup',function(){ dragging=false; });

    // Compare slider drag
    var cmpDragging=false;
    D.compareSlider.addEventListener('mousedown',function(e){ e.stopPropagation(); cmpDragging=true; });
    window.addEventListener('mousemove',function(e){ if(cmpDragging) moveCompare(e.clientX); });
    window.addEventListener('mouseup',function(){ cmpDragging=false; });
    // touch
    D.compareSlider.addEventListener('touchstart',function(e){ cmpDragging=true; e.preventDefault(); },{passive:false});
    window.addEventListener('touchmove',function(e){ if(cmpDragging && e.touches.length) moveCompare(e.touches[0].clientX); });
    window.addEventListener('touchend',function(){ cmpDragging=false; });

    D.compareToggle.addEventListener('change', updateCompare);

    // Download
    D.dlCurrent.addEventListener('click',function(){ if(images.length) downloadOne(activeIdx); });
    D.dlAll.addEventListener('click',function(){ downloadAll(); });

    // Keyboard
    document.addEventListener('keydown',function(e){
      if (!images.length) return;
      var tag=e.target.tagName;
      if ((tag==='INPUT'||tag==='TEXTAREA'||tag==='SELECT') && e.target.type!=='range') return;
      if (e.key==='ArrowLeft'){ e.preventDefault(); D.prevImg.click(); }
      else if (e.key==='ArrowRight'){ e.preventDefault(); D.nextImg.click(); }
      else if ((e.ctrlKey||e.metaKey) && e.key==='s'){ e.preventDefault(); if(images.length) downloadOne(activeIdx); }
    });
  }

  /* ============================== INIT ============================== */
  function init(){
    resolveDom();
    syncUI();
    initEvents();
    console.log('[WatermarkPro v2] Ready');
  }

  if (document.readyState==='loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
