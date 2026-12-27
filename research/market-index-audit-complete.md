# Complete audit probe 2026-12-27T14:24:26.730Z

- total 0 perFile {"client/src/data/marketIndexRecords.json":0,"client/src/data/marketIndex2024.json":0,"client/src/data/marketIndex2025.json":0,"client/src/data/marketIndex2026.json":0,"client/src/data/marketIndexArchive.json":0}
- photosDist {} photoOnly 0 noPhoto 0
- domains {}
- recordKeys 
- hits33099/20740 []
- TS unique urls 27
- https://www.pcgs.com/auctionprices/details/1927-y-318a-lm-49-k-608-ms/116601
- https://www.pcgs.com/auctionprices/details/1914-y-329-lm-63-ms/506925
- https://www.pcgs.com/auctionprices/details/1919-lm-76-ms/568446
- https://www.pcgs.com/auctionprices
- https://www.pcgs.com/auctionprices/details/1921-lm-79-ms/568448
- https://www.pcgs.com/auctionprices/details/1932-lm-108-ms/116626
- https://www.pcgs.com/auctionprices/details/1933-ms/116636
- https://coins.ha.com/itm/china/china-republic-yuan-shih-kai-mint-error-double-struck-in-collar-dollar-year-9-1920-au50-pcgs-/a/3117-31190.s
- https://www.pcgs.com/auctionprices/item/1927-1-lm-50-military-issue/523881/-8041129942686949109
- https://www.pcgs.com/auctionprices/details/1934-ms/116637
- https://www.pcgs.com/auctionprices/details/1890-08-ms/169795
- https://www.pcgs.com/auctionprices/details/1890-08-ms/511374
- https://www.pcgs.com/auctionprices/details/1890-08-ms/688006
- https://www.pcgs.com/auctionprices/details/1890-08-ms/163653
- https://www.pcgs.com/auctionprices/details/1890-08-ms/620513
- https://www.pcgs.com/auctionprices/details/1890-08-ms/166644
- https://www.pcgs.com/auctionprices/details/1890-08-ms/163546
- https://www.pcgs.com/auctionprices/details/1934-ms/766829
- https://archive.stacksbowers.com/
- https://www.ha.com
- http://data.shouxi.com/auction_special.php?id=2020&cid=1
- https://dyn1.heritagestatic.com/ha?p=1-9-7-0-4-19704983&w=200&h=400&it=product
- https://dyn1.heritagestatic.com/ha?p=3-5-3-8-0-35380538&w=200&h=400&it=product
- https://dyn1.heritagestatic.com/ha?p=${i.slice(0,5).split(
- https://pic.shouxi.com/data/pics_new/image/2026/01/20/6_1690090_1768898400_150.jpg
- https://coins.ha.com/itm/a/${au}-${l}.s`})});
- https://coins.ha.com/itm/a/${au}-${l}.s`})});for(let
- full {"name":"full","topKeys":["summary","tsExtra","recs"],"rows":0,"rowKeys":[],"verdicts":{},"sample":[]}
- render {"name":"render","topKeys":["summary","recs"],"rows":0,"rowKeys":[],"verdicts":{},"sample":[]}
- inventory {"name":"inventory","topKeys":["generated","jsonRecords","byFile","byCategory","byHouse","byHost","keys","missingUrl","tsUrlCount","tsByHost","duplicateUrlCount","duplicates","sample"],"rows":0,"rowKeys":[],"verdicts":{},"sample":[]}
- direct 0 []
- article 0 []
## frontend
49: photoViewerDistance,
50: photoViewerImageSource,
51: photoViewerNextIndex,
52: photoViewerScale,
53: photoViewerSwipeDirection,
71: type Rec = { date: string; house: string; lot: string; variety: string; published_price: string; hammer_hkd: number; url: string; auction?: string; title?: string; auction_name?: string; title_zh?: string; excerpt?: string; photo?: string; photos?: string[]; };
177: const photos = rec.photos?.length ? rec.photos : rec.photo ? [rec.photo] : [];
178: const [idx, setIdx] = useState(() => Math.max(0, photos.indexOf(src || rec.photo || "")));
180: const activePhotoSrc = photoViewerImageSource(photos, idx, src || rec.photo);
182: if (!photos.length) return;
183: setIdx((current) => photoViewerNextIndex(current, direction, photos.length));
187: }, [photos.length]);
196: } else if (event.key === "ArrowRight" && photos.length > 1) {
199: } else if (event.key === "ArrowLeft" && photos.length > 1) {
209: }, [go, onClose, photos.length]);
220: const distance = photoViewerDistance(event.touches);
230: const distance = photoViewerDistance(event.touches);
234: setScale((current) => photoViewerScale(current, distance / previousDistance));
249: const direction = photoViewerSwipeDirection(last.current, event.changedTouches, scale, photos.length);
267: onWheel={(event) => setScale((current) => photoViewerScale(current, event.deltaY < 0 ? 1.1 : 0.9))}
273: {photos.length > 1 && (<><button type="button" aria-label="上一幅" onClick={(event) => { event.stopPropagation(); go(-1); }} className="absolute left-3 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-white/15 text-white text-2xl leading-none">‹</button><button type="button" aria-label="下一幅" onClick={(event) => { event.stopPropagation(); go(1); }} className="absolute right-3 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-white/15 text-white text-2xl leading-none">›</button></>)}
274: <p onClick={(event) => event.stopPropagation()} className="text-center text-white/80 text-sm pb-[calc(16px+env(safe-area-inset-bottom))] pt-2">來源：{rec.house}{photos.length > 1 ? `（${idx + 1}/${photos.length}，左右滑動睇其他相，雙指拉大縮小）` : "（雙指拉大縮小，拖動移動）"}</p>
443: <div className="text-xs text-gray-500">{r.date} · {r.house}</div>{(r.photos?.length ? r.photos : r.photo ? [r.photo] : []).length > 0 && !locked && (<span className="flex flex-wrap justify-end gap-1 mt-1">{(r.photos?.length ? r.photos : [r.photo!]).map((src, i) => (<button key={src + i} type="button" aria-label={`放大拍品相片 ${i + 1}`} onClick={() => setPhoto({ rec: r, src })} className="shrink-0"><img src={src} alt={r.title_zh || r.title || "拍品相片"} loading="lazy" className="w-7 h-7 object-cover rounded-lg border" onError={(e) => { (e.currentTarget.parentElement as HTMLElement).style.display = "non
