import { Hono } from "hono";
import type { Env, Variables } from "../types";
import { siteReader } from "./config/read-site";
import { appearanceConfig } from "./config/appearance";
import { siteConfig } from "./config/site";
import { systemConfig } from "./config/system";
import { navigationConfig } from "./config/navigation";
import { collectionConfig } from "./config/collections";

export { defaultSiteConfig, defaultSystemConfig } from "../core/config/defaults";
export { deepMerge } from "../../../shared/config-merge";

export const configRouter = new Hono<{ Bindings: Env; Variables: Variables }>();
configRouter.route("/", siteReader);
configRouter.route("/", siteConfig);
configRouter.route("/", appearanceConfig);
configRouter.route("/", systemConfig);
configRouter.route("/", navigationConfig);
configRouter.route("/", collectionConfig);
