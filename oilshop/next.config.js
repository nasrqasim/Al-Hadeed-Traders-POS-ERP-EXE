const path = require("path");

const isDesktopBuild = process.env.ALHADID_DESKTOP_BUILD === "1";

/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(isDesktopBuild ? { output: "standalone" } : {}),
  ...(isDesktopBuild ? { images: { unoptimized: true } } : {}),
  experimental: {
    serverComponentsExternalPackages: ["mongoose"],
    workerThreads: false,
    cpus: 1,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  ...(isDesktopBuild
    ? {
        webpack: (config, { webpack }) => {
          const desktopAdminPath = path.resolve(
            __dirname,
            "src/lib/firestore/admin.desktop.ts"
          );
          config.plugins.push(
            new webpack.NormalModuleReplacementPlugin(
              /@\/lib\/firestore\/admin$/,
              desktopAdminPath
            ),
            new webpack.NormalModuleReplacementPlugin(
              /^\.\/admin$/,
              (resource) => {
                if (
                  resource.context &&
                  resource.context.replace(/\\/g, "/").endsWith("src/lib/firestore")
                ) {
                  resource.request = desktopAdminPath;
                }
              }
            )
          );
          return config;
        },
      }
    : {}),
};

module.exports = nextConfig;
