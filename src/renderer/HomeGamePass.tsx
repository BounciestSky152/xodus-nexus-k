import {useEffect,useState} from 'react';
import {CircleAlert,Gamepad2,LoaderCircle,RefreshCw} from 'lucide-react';
import type {CatalogProduct,RecentGamePassShelf} from '../shared/types';

export interface RecentGamePassState {
  shelf?: RecentGamePassShelf;
  loading: boolean;
  error?: string;
}

/** Public shelf data. It is independent of the signed-in account and is only
 * refreshed by an explicit retry, never by each render or keystroke. */
export function useRecentGamePassShelf(): RecentGamePassState & {retry:()=>void} {
  const [state,setState]=useState<RecentGamePassState>({loading:true});
  const [revision,setRevision]=useState(0);
  useEffect(()=>{
    let active=true;
    setState(previous=>({shelf:previous.shelf,loading:true}));
    const api=window.launcher as Window['launcher']&{getRecentGamePassShelf?:()=>Promise<RecentGamePassShelf>};
    if(!api.getRecentGamePassShelf){
      // Older test harnesses may not expose the optional channel.
      setState({loading:false});
      return;
    }
    void api.getRecentGamePassShelf().then(value=>{
      if(!active)return;
      const staleMessage=value.stale
        ?value.products.length?'Showing the last loaded PC Game Pass list. Try again to refresh.':'The PC Game Pass catalog could not be loaded. Check your connection and try again.'
        :undefined;
      setState({shelf:value,loading:false,error:staleMessage});
    }).catch(()=>{
      if(!active)return;
      setState(previous=>({shelf:previous.shelf,loading:false,
        error:previous.shelf?.products.length
          ?'Showing the last loaded PC Game Pass list. Try again to refresh.'
          :'The PC Game Pass catalog could not be loaded. Check your connection and try again.'}));
    });
    return ()=>{active=false;};
  },[revision]);
  return {...state,retry:()=>setRevision(value=>value+1)};
}

export function HomeGamePassSection({shelf,loading,error,retry,open}:RecentGamePassState&{
  retry:()=>void;
  open:(product:CatalogProduct)=>void;
}) {
  const products=shelf?.products??[];
  return <section className="home-gamepass" aria-labelledby="home-gamepass-title" aria-busy={loading||undefined}>
    <div className="section-title">
      <h2 id="home-gamepass-title">{'Recently added in Game Pass'}</h2>
      {loading?<span className="shelf-loading" role="status" aria-label={'Loading live Store collection…'}><LoaderCircle className="spin"/></span>:null}
    </div>
    {products.length>0
      ? <>
          <div className="poster-row">
            {products.map(product=><button className="poster-card home-gamepass-card" key={product.productId} data-gamepad-key={`home-gamepass:${product.productId}`}
              onClick={()=>open(product)}>
              {product.posterUrl
                ?<img className="game-cover cover-store" src={product.posterUrl} alt={`${product.title} artwork`}/>
                :<div className="cover-placeholder"><Gamepad2/></div>}
              <strong title={product.title}>{product.title}</strong>
              <span>{product.publisher??product.productId}</span>
              <small className="gamepass-badge">{'Game Pass'}</small>
            </button>)}
          </div>
          {error?<div className="shelf-warning" role="status"><CircleAlert/><span>{error}</span><button onClick={retry}><RefreshCw/>{'Try again'}</button></div>:null}
        </>
      : loading
        ? <div className="catalog-loading" role="status"><LoaderCircle className="spin"/><span>{'Loading live Store collection…'}</span></div>
        : error
          ? <div className="catalog-empty" role="alert"><CircleAlert/><h2>{error}</h2><button className="secondary" onClick={retry}><RefreshCw/>{'Try again'}</button></div>
          : <div className="catalog-empty" role="status"><Gamepad2/><h2>{'No new PC Game Pass games are available right now.'}</h2></div>}
  </section>;
}
