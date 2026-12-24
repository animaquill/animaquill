import { SCENE_PAGE_PATH } from "@animaquill/scene/policy";
import { CACHE, COMPOSITOR_PAGE, siteHeaders, type Sites } from "./sites.ts";

/**
 * The configuration of Caddy that serves the static site (vite.config.ts writes it next to the
 * site): the editor on port 8080, the compositor on 8081, the scenes, all of them, on 8082. A proxy
 * in front ends TLS and takes each name to its port. Every header comes from `siteHeaders`, which
 * says why each is so: a policy that is one word off is a hole nobody sees.
 */
export function caddyfileOf(sites: Sites): string {
  const headers = siteHeaders(sites);
  const lines = (site: Readonly<Record<string, string>>, indent: string) =>
    Object.entries(site)
      .map(([name, value]) => `${indent}${name} ${JSON.stringify(value)}`)
      .join("\n");
  return `{
	admin off
	auto_https off
	persist_config off
}

# The editor. The code goes compressed, which is less than a third of it: as the build has written
# it, next to each file, for every browser there is, and anew only for what does not take that.
:8080 {
	root * /site
	encode zstd gzip

	header {
${lines({ "X-Content-Type-Options": "nosniff", ...headers.editor }, "\t\t")}
	}

	# The maps of the code are not in the site. Should one ever get in there, it does not leave.
	@maps path *.map
	respond @maps 404

	# File names under /assets contain a hash of their content, and those of fonts their version.
	@hashed path /assets/* /fonts/*
	header @hashed Cache-Control ${JSON.stringify(CACHE.hashed)}
	@plain not path /assets/* /fonts/*
	header @plain Cache-Control ${JSON.stringify(CACHE.plain)}

	# The editor is one page: which project it has open is in its path. Those under /offline are
	# older addresses, which the editor takes to the same places.
	@editor path / /p/* /offline /offline/*
	rewrite @editor /index.html

	file_server {
		precompressed br
	}
}

# The compositor: only its page and its code. It runs with an opaque origin, so its modules need CORS.
:8081 {
	root * /site
	encode zstd gzip

	@open {
		path ${COMPOSITOR_PAGE} /assets/*
		not path *.map
	}
	handle @open {
		header {
${lines({ "X-Content-Type-Options": "nosniff", ...headers.compositor, "Cache-Control": CACHE.plain }, "\t\t\t")}
		}
		file_server {
			precompressed br
		}
	}

	handle {
		respond 404
	}
}

# The page scenes run on, which is all their sites have. Its policy is the sandbox.
:8082 {
	root * /site

	@page path ${SCENE_PAGE_PATH}
	handle @page {
		header {
${lines({ "X-Content-Type-Options": "nosniff", ...headers.scene, "Cache-Control": CACHE.plain }, "\t\t\t")}
		}
		file_server
	}

	handle {
		respond 404
	}
}
`;
}
