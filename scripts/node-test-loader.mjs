import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const extensions = [".ts", ".tsx", ".js", ".mjs"];

function existingModuleUrl(basePath) {
  const candidates = [
    basePath,
    ...extensions.map((extension) => `${basePath}${extension}`),
    ...extensions.map((extension) => path.join(basePath, `index${extension}`)),
  ];

  for (const candidate of candidates) {
    try {
      if (statSync(candidate).isFile()) return pathToFileURL(candidate).href;
    } catch {
      // Continue until a matching source module is found.
    }
  }

  return null;
}

export function resolve(specifier, context, nextResolve) {
  let sourcePath = null;

  if (specifier.startsWith("@/")) {
    sourcePath = path.join(root, "src", specifier.slice(2));
  } else if (specifier.startsWith(".") && context.parentURL) {
    sourcePath = fileURLToPath(new URL(specifier, context.parentURL));
  }

  if (
    sourcePath &&
    (specifier.endsWith(".svg?raw") || specifier.endsWith(".md?raw") || specifier.endsWith(".md"))
  ) {
    const rawPath = sourcePath.endsWith("?raw") ? sourcePath.slice(0, -4) : sourcePath;
    return { url: `${pathToFileURL(rawPath).href}?raw`, shortCircuit: true };
  }

  if (sourcePath && !path.extname(sourcePath)) {
    const url = existingModuleUrl(sourcePath);
    if (url) return { url, shortCircuit: true };
  }

  if (sourcePath && /\.(?:png|jpe?g|webp|gif|svg|ico|css|json)$/.test(sourcePath)) {
    return { url: pathToFileURL(sourcePath).href, shortCircuit: true };
  }

  return nextResolve(specifier, context);
}

export function load(url, context, nextLoad) {
  if (url.endsWith(".css")) {
    return { format: "module", source: "export {};", shortCircuit: true };
  }
  if (
    url.endsWith(".svg?raw") ||
    url.endsWith(".md?raw") ||
    url.endsWith(".md") ||
    url.includes(".md?")
  ) {
    const rawUrl = url.includes("?") ? url.slice(0, url.indexOf("?")) : url;
    const source = readFileSync(fileURLToPath(new URL(rawUrl)), "utf8");
    return {
      format: "module",
      source: `export default ${JSON.stringify(source)};`,
      shortCircuit: true,
    };
  }
  if (/\.(?:png|jpe?g|webp|gif|svg|ico)$/.test(url)) {
    return {
      format: "module",
      source: `export default ${JSON.stringify(url)};`,
      shortCircuit: true,
    };
  }
  if (url.endsWith(".json")) {
    if (
      url.includes("/node_modules/") ||
      context.format === "json" ||
      context.importAttributes?.type === "json"
    ) {
      return nextLoad(url, context);
    }
    const source = readFileSync(fileURLToPath(url), "utf8");
    return { format: "module", source: `export default ${source};`, shortCircuit: true };
  }
  if (url.endsWith(".tsx") || url.endsWith(".ts")) {
    const filePath = fileURLToPath(url);
    const source = readFileSync(filePath, "utf8");
    const isJsx = url.endsWith(".tsx");
    const output = ts.transpileModule(source, {
      fileName: filePath,
      compilerOptions: {
        jsx: isJsx ? ts.JsxEmit.ReactJSX : ts.JsxEmit.None,
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
      },
      transformers: {
        before: [
          (transformContext) => (rootNode) => {
            const visit = (node) => {
              if (
                ts.isPropertyAccessExpression(node) &&
                node.name.text === "env" &&
                ts.isMetaProperty(node.expression) &&
                node.expression.keywordToken === ts.SyntaxKind.ImportKeyword
              ) {
                return ts.factory.createObjectLiteralExpression([
                  ts.factory.createPropertyAssignment(
                    "MODE",
                    ts.factory.createStringLiteral("test"),
                  ),
                  ts.factory.createPropertyAssignment("DEV", ts.factory.createFalse()),
                  ts.factory.createPropertyAssignment("PROD", ts.factory.createFalse()),
                ]);
              }
              return ts.visitEachChild(node, visit, transformContext);
            };
            return ts.visitNode(rootNode, visit);
          },
        ],
      },
    });
    return { format: "module", source: output.outputText, shortCircuit: true };
  }

  return nextLoad(url, context);
}
