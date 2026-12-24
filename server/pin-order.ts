import type { Destination } from "./batch-plan";

export type OrderedPin = {
  sequence: number;
  group: number;
  groupPin: number;
  productPin: number;
  title: string;
  url: string;
};

// Read a bounded page of the rotation without expanding the whole request.
export function pinOrder(destinations: Destination[], offset = 0, limit = 25): OrderedPin[] {
  if (destinations.some(d=>d.auto)) throw new Error("Product research is required before ordering this request.");
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100)
    throw new Error("Invalid order preview range.");
  const buckets: {key:string;count:number;groups:{index:number;count:number;title:string;url:string}[]}[] = [];
  const byKey = new Map<string, (typeof buckets)[number]>();
  let total = 0;
  for (const [index,d] of destinations.entries()) {
    if (!Number.isSafeInteger(d.count) || d.count < 1) throw new Error("Invalid pin allocation.");
    total += d.count;
    if (!Number.isSafeInteger(total)) throw new Error("Invalid pin total.");
    const key = d.url || "no-link";
    let bucket = byKey.get(key);
    if (!bucket) {
      bucket = {key,count:0,groups:[]};
      byKey.set(key,bucket); buckets.push(bucket);
    }
    bucket.count += d.count;
    bucket.groups.push({index,count:d.count,title:d.title || d.url || "No-link idea",url:d.url});
  }
  if (offset >= total) return [];
  const through = (round:number) => buckets.reduce((sum,b)=>sum+Math.min(round,b.count),0);
  let low = 0, high = buckets.reduce((n,b)=>Math.max(n,b.count),0);
  while (low < high) {
    const mid = low + Math.ceil((high-low)/2);
    if (through(mid) <= offset) low=mid; else high=mid-1;
  }
  let round = low, skip = offset-through(round);
  const result:OrderedPin[] = [];
  while (result.length < limit && offset+result.length < total) {
    for (const bucket of buckets) {
      if (bucket.count <= round) continue;
      if (skip) { skip--; continue; }
      let local = round;
      for (const group of bucket.groups) {
        if (local >= group.count) { local-=group.count; continue; }
        result.push({sequence:offset+result.length+1,group:group.index+1,groupPin:local+1,productPin:round+1,title:group.title,url:group.url});
        break;
      }
      if (result.length === limit || offset+result.length === total) break;
    }
    round++;
  }
  return result;
}
export function orderInstructions(destinations: Destination[]) {
  const rotation = `One pin per product or link, in the order they first appear, then around again with a new scene. Skip a product when its count is used up. The same exact link counts as one product, and all no-link pins share one place in the rotation. Example with three products: A1, B1, C1, A2, B2, C2, never A1, A2, A3.
Continue the same rotation across 25-pin part boundaries. Add the rows to the Sheet in this mixed order; the website posts Ready rows from top to bottom.`;
  if (destinations.some(d=>d.auto)) return `POSTING ORDER: CHOOSE PRODUCTS FIRST, THEN MIX THEM
The store and category links above are places to research, not final pin destinations. Pick real products there and give them pins until each count is reached. Keep every product and overview count the member chose. Save the product, link and count plan in this account's Plan rows before creating images. Reuse that resolved plan on resume instead of choosing again.
${rotation}`;
  const preview = pinOrder(destinations);
  return `POSTING ORDER: MIX THE PRODUCTS, NEVER POST THEM IN BLOCKS
${rotation}
The first ${preview.length} slots are fixed (slot | allocation | pin of that allocation):
${preview.map(p=>`${p.sequence} | ${p.group} | ${p.groupPin}`).join("\n")}`;
}
