import { Hono } from "hono";
import type { Env, Variables } from "../types";
import { canEdit, canManage } from "../../../shared/workspace-access";
import { matchReader, requireAdmin, requireReader } from "../core/middleware";
import {
  storageConfig,
  saveStorageConfig,
  storageAdapter,
  validateStorageEndpoint,
  StorageError,
  type StorageChannel,
} from "../core/storage";
export const storageRouter = new Hono<{ Bindings: Env; Variables: Variables }>();
storageRouter.use("*", requireReader, matchReader);
function destination(channel: StorageChannel, editor: boolean, manager: boolean) {
  const { id, name, enabled, accessKeyId, secretAccessKey, provider, endpoint, bucket, region, pathStyle } = channel;
  const hasCredentials = !!accessKeyId && !!secretAccessKey;
  const choice = { id, name, enabled, canUpload: editor && enabled && hasCredentials };
  if (!manager) return choice;
  return { ...choice, provider, endpoint, bucket, region, pathStyle, accessKeyId: "", secretAccessKey: "", hasCredentials };
}
storageRouter.get("/", async (c) => {
  try {
    const config = await storageConfig(c.env);
    const editor = canEdit(c.get("user")), manager = canManage(c.get("user"));
    return c.json({
      success: true,
      data: {
        defaultId: config.defaultId,
        r2Available: !!c.env.STORAGE,
        canUpload: editor,
        channels: config.channels.map(channel => destination(channel, editor, manager)),
      },
    });
  } catch (e) {
    return c.json({ success: false, error: e instanceof StorageError ? e.message : "读取存储配置失败" }, 503);
  }
});
storageRouter.put("/", requireAdmin, async (c) => {
  try {
    const body = await c.req.json();
    const config = await storageConfig(c.env);
    if (body.channel) {
      const input = body.channel;
      if (typeof input.id !== "string" || !/^[a-z0-9-]{1,48}$/.test(input.id) || input.id === "r2")
        throw new StorageError("存储标识须为小写字母、数字或连字符，且不可为 r2", 400);
      const existing = config.channels.find((c) => c.id === input.id);
      if (!existing && config.channels.length >= 20) throw new StorageError("最多配置 20 个存储桶", 400);
      const channel: StorageChannel = {
        id: input.id,
        name: String(input.name || "")
          .trim()
          .slice(0, 60),
        provider: String(input.provider || "custom").slice(0, 40),
        endpoint: validateStorageEndpoint(String(input.endpoint || "")),
        bucket: String(input.bucket || ""),
        region: String(input.region || "auto"),
        pathStyle: input.pathStyle === true,
        enabled: input.enabled !== false,
        accessKeyId: String(input.accessKeyId || existing?.accessKeyId || ""),
        secretAccessKey: String(input.secretAccessKey || existing?.secretAccessKey || ""),
      };
      if (
        !channel.name ||
        !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(channel.bucket) ||
        channel.bucket.includes("..") ||
        !channel.accessKeyId ||
        !channel.secretAccessKey ||
        channel.accessKeyId.length > 256 ||
        channel.secretAccessKey.length > 256 ||
        !/^[a-z0-9-]{1,64}$/.test(channel.region)
      )
        throw new StorageError("请检查名称、桶名、区域和访问凭据", 400);
      if (
        existing &&
        ["endpoint", "bucket", "region", "pathStyle"].some(
          (k) => (existing as any)[k] !== (channel as any)[k],
        )
      )
        throw new StorageError("现有存储桶地址不可变更，以免已发布图片失效；请新建另一配置", 400);
      config.channels = existing
        ? config.channels.map((c) => (c.id === channel.id ? channel : c))
        : [...config.channels, channel];
    }
    if (body.defaultId !== undefined) {
      if (body.defaultId === "r2" && !c.env.STORAGE)
        throw new StorageError("当前环境未绑定 R2，请选择已启用的存储桶", 400);
      if (body.defaultId !== "r2" && !config.channels.some((c) => c.id === body.defaultId && c.enabled))
        throw new StorageError("默认上传桶不存在或已停用", 400);
      config.defaultId = body.defaultId;
    }
    if (config.defaultId !== "r2" && !config.channels.some((c) => c.id === config.defaultId && c.enabled))
      throw new StorageError("请先更换默认上传桶，再停用当前桶", 400);
    await saveStorageConfig(c.env, config);
    return c.json({ success: true });
  } catch (e) {
    return c.json(
      { success: false, error: e instanceof StorageError ? e.message : "存储设置保存失败" },
      e instanceof StorageError ? e.status : 500,
    );
  }
});
storageRouter.post("/:id/test", requireAdmin, async (c) => {
  try {
    const { bucket } = await storageAdapter(c.env, c.req.param("id"));
    await bucket.list({ limit: 1 });
    return c.json({ success: true, message: "已连接存储桶并读取文件列表；上传和删除仍需相应对象权限" });
  } catch (e) {
    return c.json({ success: false, error: e instanceof StorageError ? e.message : "连接存储桶失败" }, 503);
  }
});
