import { profileImage } from "./profile-image";
import { getDynamicSiteConfig } from "./dynamic-config";
import { url } from "./url-utils";

export async function momentAuthor(request: Request) {
	const { profile: profileConfig } = await getDynamicSiteConfig(request);
	const image = await profileImage(profileConfig.avatar ?? "", "moment");
	return {
		name: profileConfig.name,
		avatar: image.src,
		avatarSrcset: image.srcset,
		avatarWidth: image.width,
		avatarHeight: image.height,
		url: url("/about/"),
	};
}
