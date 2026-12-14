/** A fresh list for each consumer so editing one profile never changes a preset. */
export function defaultProfileLinks() {
  return [
    { name: "Twitter", icon: "fa6-brands:twitter", url: "https://twitter.com" },
    { name: "Steam", icon: "fa6-brands:steam", url: "https://store.steampowered.com" },
    { name: "GitHub", icon: "fa6-brands:github", url: "https://github.com/yiran168/Shirine" },
    { name: "B 站", icon: "fa6-brands:bilibili", url: "https://www.bilibili.com/" },
    { name: "QQ", icon: "fa6-brands:qq", url: "https://im.qq.com/" },
    { name: "飞书", icon: "feishu", url: "https://www.feishu.cn/" },
  ];
}
