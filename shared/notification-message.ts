export const noticeKinds=["comments","friends","replies"] as const;
export type NoticeKind=typeof noticeKinds[number];
export type DeliveryChannel="email"|"feishu";
export const noticeLabels={comments:"有新的评论等待审核",friends:"有新的友链申请等待审核",replies:"你收到了一条新回复"};
export function noticeMessage(kind:NoticeKind,channel:DeliveryChannel,test=false) {
  const prefix=test?"【测试通知】":"";
  const subject=prefix+"Shirine · "+noticeLabels[kind];
  const action=kind==="replies"?"在个人中心查看未读回复":"在管理后台查看";
  const text=channel==="feishu"?subject+"，请前往管理后台查看。"
    :prefix+noticeLabels[kind]+"。请登录 Shirine，"+action+"。你可以在个人中心关闭此类通知。";
  return {subject,text};
}
export interface DeliveryRow {
  id:number; kind:NoticeKind; channel:DeliveryChannel; test:boolean;
  result:"accepted"|"rejected"|"timeout"|"quota"|"unconfirmed"; attempt:number;
  createdAt:number; retried:boolean;
}
