import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join,resolve} from "node:path";
import {randomUUID} from "node:crypto";
import {defaultState,COINS,validateCoinConfig} from "./config.js";

export class Store {
  constructor(dir){this.dir=resolve(dir);this.file=join(this.dir,"state.json");this.state=null;this.chain=Promise.resolve();}
  async init(){
    await mkdir(this.dir,{recursive:true});
    try {const raw=JSON.parse(await readFile(this.file,"utf8"));
      if(raw.version!==1||!raw.coins||typeof raw.coins!=="object")throw new Error("Incompatible persisted state");
      const clean=defaultState();
      for(const coin of COINS){
        const {coin:_ignoredCoin,symbol:_ignoredSymbol,...editable}=raw.coins[coin]??{};
        clean.coins[coin]=validateCoinConfig(coin,editable);
      }
      this.state={...clean,paper:raw.paper??{},journal:raw.journal??[],research:raw.research??{},createdAt:raw.createdAt??clean.createdAt};
    }catch(err){if(err.code!=="ENOENT")throw err;this.state=defaultState();await this.#save();}
    return this;
  }
  async #save(){
    const name=join(this.dir,`.state-${randomUUID()}.tmp`);
    await writeFile(name,JSON.stringify(this.state,null,2),{mode:0o600});await rename(name,this.file);
  }
  async update(mutator){
    const operation=this.chain.then(async()=>{
      const next=structuredClone(this.state);const result=await mutator(next);
      const before=this.state;this.state=next;
      try{await this.#save();}catch(e){this.state=before;throw e;}
      return result;
    });
    this.chain=operation.catch(()=>{});
    return operation;
  }
  snapshot(){return structuredClone(this.state);}
}
