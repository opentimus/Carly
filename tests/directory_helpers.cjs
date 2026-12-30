// Copyright 2027 Wuhan Haici Technology Co., Ltd. (武汉海辞科技有限公司)
// SPDX-License-Identifier: Apache-2.0
const vm = require('node:vm');
const {execFileSync} = require('node:child_process');
const path = require('node:path');
module.exports=function directory(page){
  const source=execFileSync('python3',['-c',[
    'import build_page as b',
    'from build_html import render_html',
    'from argparse import Namespace',
    'import sys',
    'k=sys.argv[1]',
    'data=b.BUILDERS[k](Namespace(title=k),b.load_pack(str(b.PACK)))',
    'print(render_html(data,str(b.TEMPLATES[k])))'
  ].join('\n'),page],{cwd:path.resolve(__dirname,'../skills/timus-app-data/scripts'),encoding:'utf8'});
  const elements={}, requests=[];
  const node=id=>elements[id]??={classList:{toggle(){},add(){},remove(){},contains(){return false;}},value:'',textContent:'',innerHTML:'',addEventListener(){},setAttribute(){},focus(){},querySelector(){return null;}};
  const context=vm.createContext({URLSearchParams,location:{search:''},window:{__TIMUS_LOCAL__:true},
    document:{getElementById:node,querySelector:()=>null,addEventListener(){}},
    fetch:async(url,options)=>{
      requests.push([url,JSON.parse(options.body)]);
      return {ok:true,json:async()=>({data:{}})};
    }});
  const js=source.split('<script>').pop().split('</script>')[0];
  vm.runInContext(js.slice(0,js.lastIndexOf('init();')), context);
  return {run:code=>vm.runInContext(code,context),requests,node};
};
