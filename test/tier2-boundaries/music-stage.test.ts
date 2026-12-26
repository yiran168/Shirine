import { expect, test } from "bun:test";
import { filterPlaylist,formatTime } from "../../client/src/utils/music/stage";

test("filtering the music room keeps source indices and only searches the artist and title", () => {
  const playlist = [
    { id:"a",title:"Ocean",artist:"North",source:"/track/one" },
    { id:"b",title:"Ocean",artist:"South",source:"/track/two" },
    { id:"c",title:"Ｆｌｏｗ",artist:"南",source:"/track/three" },
  ];
  expect(filterPlaylist(playlist,"South  OCEAN")).toEqual([{track:playlist[1],index:1}]);
  expect(filterPlaylist(playlist,"flow 南")[0].index).toBe(2);
  expect(filterPlaylist(playlist,"/track")).toHaveLength(0);
  expect(filterPlaylist(playlist,"  ")).toHaveLength(3);
  expect(formatTime(719.99)).toBe("11:59");
  expect(formatTime(Number.NaN)).toBe("0:00");
});
