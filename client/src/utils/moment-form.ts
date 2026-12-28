import { momentGroups, momentVideo, type PlacedVideo } from "../../../shared/moment-video";
import { editorMediaPath, stableEditorMedia } from "./media-library";
import type { MomentDocument } from "../../../shared/writing";

export type MediaPhoto={kind:"photo";src:string;alt:string};
export type MediaVideo={kind:"video";url:string;title:string;cover:string};
export type MomentMedia=MediaPhoto | MediaVideo;
export function emptyMoment() {
  return {id:0,media:[] as MomentMedia[],content:"",mood:"✨",category:"",location:"",tags:"",pinned:false,draft:false,imageUrl:""};
}
export type MomentForm = ReturnType<typeof emptyMoment>;

export function momentFormFrom(source: MomentDocument): MomentForm {
  const { id, content, images, videos, mood, category, location, tags, draft, pinned } = source;
  return {
    id, media: orderedMedia(images, videos), imageUrl: "", tags: tags.join(", "),
    content: stableEditorMedia(content), mood, category, location, draft, pinned,
  };
}

export function orderedMedia(photos:{src:string;alt:string}[],videos?:PlacedVideo[],first?:unknown) {
  const legacy=momentVideo(first);
  const groups=momentGroups(photos,videos??(legacy?[{...legacy,after:0}]:[]));
  const media:MomentMedia[]=[];
  for(const item of groups) {
    if(item.video){
      const {url,title,cover}=item.video;
      media.push({kind:"video",url,title,cover:editorMediaPath(cover)});
    } else for(const photo of item.images)media.push({kind:"photo",src:editorMediaPath(photo.src),alt:photo.alt});
  }
  return media;
}

export function splitMedia(media:MomentMedia[]) {
  const photos:{src:string;alt:string}[]=[],videos:PlacedVideo[]=[];
  let valid=true;
  for(const item of media) {
    if (item.kind==="photo") photos.push({src:editorMediaPath(item.src),alt:item.alt});
    else if(item.url || item.title || item.cover) {
      const video=momentVideo(item);
      if (!video)valid=false;
      else videos.push({...video,cover:editorMediaPath(video.cover),after:photos.length});
    }
  }
  return {photos,videos,valid};
}
