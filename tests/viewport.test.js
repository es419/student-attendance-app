const {test}=require('node:test');
const assert=require('node:assert/strict');
const {geometry}=require('../viewport.js');
const base={fixedHeight:844,visualHeight:844,innerHeight:844,screenHeight:844};
test('full-screen iOS retains safe area once, not twice',()=>{
  assert.deepEqual(geometry({...base,safeBottom:34,standaloneIOS:true}),{top:0,bottom:0,keyboard:false,navBottom:34});
});
test('shortened iOS fixed viewport never expands to the full screen',()=>{
  assert.deepEqual(geometry({...base,fixedHeight:784,visualHeight:784,innerHeight:784,safeBottom:34,standaloneIOS:true}),{top:0,bottom:0,keyboard:false,navBottom:8});
});
test('visual viewport smaller than layout is respected without charging excluded safe area again',()=>{
  assert.deepEqual(geometry({...base,visualHeight:784,safeBottom:34,standaloneIOS:true}),{top:0,bottom:60,keyboard:false,navBottom:8});
});
test('keyboard overlay and viewport panning use the same measured bounds',()=>{
  assert.deepEqual(geometry({...base,visualHeight:420,visualTop:50,typing:true,safeBottom:34}),{top:50,bottom:374,keyboard:true,navBottom:8});
});
test('keyboard detected when the browser resizes both fixed and visual viewport',()=>{
  assert.equal(geometry({...base,fixedHeight:420,innerHeight:420,visualHeight:420,typing:true,baselineHeight:844}).keyboard,true);
});
test('pinch zoom is not mistaken for keyboard or smaller layout viewport',()=>{
  assert.deepEqual(geometry({...base,visualHeight:422,visualTop:30,scale:2,typing:true,safeBottom:34}),{top:0,bottom:0,keyboard:false,navBottom:34});
});
test('non-iOS preserves actual safe area independent of hardware screen size',()=>{
  assert.equal(geometry({...base,screenHeight:950,safeBottom:34}).navBottom,34);
});
test('old browsers with no visual viewport fall back to actual fixed box',()=>{
  assert.deepEqual(geometry({fixedHeight:760,safeBottom:0}),{top:0,bottom:0,keyboard:false,navBottom:8});
});
