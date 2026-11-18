import packageJson from "../../package.json";

const currentYear = new Date().getFullYear();

export const APP_CONFIG = {
  name: "naevis",
  version: packageJson.version,
  copyright: `© ${currentYear}, naevis.`,
  meta: {
    title: "naevis — Attack Operations Console",
    description: "Multi-agent attack operations, monitoring and evidence console",
  },
};
