// Native binding contracts for installed add-ons: entry, exports, routes and
// capabilities Core binds explicitly. Compatibility comes from each add-on's
// declared piclaw.compatibleVersions, not from version or source-digest pins.
export const installedAddonProfiles = {
  "autoresearch": {
    "label": "Autoresearch",
    "name": "@rcarmo/piclaw-addon-autoresearch",
    "entry": "index.ts",
    "routes": [],
    "configActions": [],
    "skillPaths": [
      "skills/autoresearch-create"
    ],
    "nativeExports": {
      "index.ts": [
        "getAutoresearchPrompt",
        "createAutoresearchToolDefinitions",
        "bindNativeAutoresearchObserver"
      ]
    },
    "requiresNativeBinding": true
  },
  "proxmox": {
    "label": "proxmox",
    "name": "@rcarmo/piclaw-addon-proxmox",
    "entry": "index.ts",
    "events": [],
    "nativeExports": {
      "index.ts": [
        "createProxmoxTool",
        "getProxmoxPrompt"
      ]
    },
    "skillPaths": [
      "skills/proxmox-guest-compare-chart/SKILL.md"
    ],
    "requiresNativeBinding": true,
    "routes": [],
    "configActions": []
  },
  "portainer": {
    "label": "portainer",
    "name": "@rcarmo/piclaw-addon-portainer",
    "entry": "index.ts",
    "events": [],
    "nativeExports": {
      "index.ts": [
        "createPortainerTool",
        "getPortainerPrompt"
      ]
    },
    "skillPaths": [
      "skills/portainer-container-compare-chart/SKILL.md"
    ],
    "requiresNativeBinding": true,
    "routes": [],
    "configActions": []
  },
  "remote-peer": {
    "label": "remote-peer",
    "name": "@rcarmo/piclaw-addon-remote-peer",
    "entry": "index.ts",
    "events": [],
    "nativeExports": {
      "native.ts": [
        "createRemotePeerTool",
        "createRemotePeerNativeHostPorts",
        "createRemotePeerNativeRoutes"
      ]
    },
    "skillPaths": [
      "skills/remote-peer/SKILL.md"
    ],
    "requiresNativeBinding": true,
    "routes": [],
    "configActions": [
      "config",
      "dashboard"
    ]
  },
  "imap": {
    "label": "imap",
    "name": "@rcarmo/piclaw-addon-imap",
    "entry": "index.ts",
    "events": [],
    "nativeExports": {
      "index.ts": [
        "createImapTool",
        "disposeImapPool"
      ]
    },
    "skillPaths": [],
    "requiresNativeBinding": true,
    "routes": [],
    "configActions": []
  },
  "late-night-regrets": {
    "label": "late-night-regrets",
    "name": "@rcarmo/piclaw-addon-late-night-regrets",
    "entry": "index.ts",
    "events": [],
    "nativeExports": {
      "native.ts": [
        "createLateNightRegrets",
        "readExchanges"
      ]
    },
    "skillPaths": [
      "skills/late-night-regrets/SKILL.md"
    ],
    "requiresNativeBinding": true,
    "routes": [],
    "configActions": [
      "config",
      "models"
    ]
  },
  "codex-conversion": {
    "label": "codex-conversion",
    "name": "@rcarmo/piclaw-addon-codex-conversion",
    "entry": "src/index.ts",
    "events": [],
    "nativeExports": {
      "src/native.ts": [
        "createNativeCodexHooks"
      ],
      "src/native-patch.ts": [
        "createNativeApplyPatchFactory"
      ],
      "src/native-provider-tools.ts": [
        "createNativeWebSearchTool",
        "createNativeImageGenerationTool",
        "createNativeViewImageTool"
      ],
      "src/native-provider.ts": [
        "bindNativeCodexProvider",
        "createNativeCodexProfile",
        "createNativeCodexOutput"
      ],
      "src/native-process.ts": [
        "createNativeProcessPool",
        "createNativeExecCommandTool",
        "createNativeWriteStdinTool"
      ]
    },
    "skillPaths": [],
    "requiresNativeBinding": true,
    "routes": [],
    "configActions": []
  },
  "diagram-tools": {
    "resourceEntry": "native-resources.ts",
    "label": "diagram-tools",
    "name": "@rcarmo/piclaw-addon-diagram-tools",
    "entry": "",
    "events": [],
    "nativeExports": {},
    "skillPaths": [
      "skills/diagram-colour-picker/SKILL.md",
      "skills/diagram-workflow/SKILL.md"
    ],
    "requiresNativeBinding": false,
    "routes": [],
    "configActions": []
  },
  "export-timeline-pdf": {
    "resourceEntry": "native-resources.ts",
    "label": "export-timeline-pdf",
    "name": "@rcarmo/piclaw-addon-export-timeline-pdf",
    "entry": "",
    "events": [],
    "nativeExports": {},
    "skillPaths": [
      "skills/export-timeline-pdf/SKILL.md"
    ],
    "requiresNativeBinding": false,
    "routes": [],
    "configActions": []
  },
  "kanban-editor": {
    "resourceEntry": "native-resources.ts",
    "label": "kanban-editor",
    "name": "@rcarmo/piclaw-addon-kanban-editor",
    "entry": "index.ts",
    "events": [],
    "nativeExports": {},
    "skillPaths": [],
    "requiresNativeBinding": false,
    "routes": [],
    "configActions": []
  },
  "yolo-vibe": {
    "resourceEntry": "native-resources.ts",
    "label": "yolo-vibe",
    "name": "@rcarmo/piclaw-addon-yolo-vibe",
    "entry": "index.ts",
    "events": [],
    "nativeExports": {},
    "skillPaths": [],
    "requiresNativeBinding": false,
    "routes": [],
    "configActions": []
  },
  "mindmap": {
    "resourceEntry": "native-resources.ts",
    "label": "mindmap",
    "name": "@rcarmo/piclaw-addon-mindmap",
    "entry": "index.ts",
    "events": [],
    "nativeExports": {},
    "skillPaths": [],
    "requiresNativeBinding": true,
    "routes": [
      "/mindmap-vendor"
    ],
    "configActions": []
  },
  "web-viewer": {
    "resourceEntry": "native-resources.ts",
    "label": "web-viewer",
    "name": "@rcarmo/piclaw-addon-web-viewer",
    "entry": "index.ts",
    "events": [],
    "nativeExports": {
      "index.ts": [
        "generateHtmlViewerPage",
        "handleRoute"
      ]
    },
    "skillPaths": [],
    "requiresNativeBinding": true,
    "routes": [
      "/html-viewer",
      "/image-viewer",
      "/video-viewer"
    ],
    "configActions": []
  },
  "eml-viewer": {
    "resourceEntry": "native-resources.ts",
    "label": "eml-viewer",
    "name": "@rcarmo/piclaw-addon-eml-viewer",
    "entry": "index.ts",
    "events": [],
    "nativeExports": {
      "index.ts": [
        "handleRoute"
      ]
    },
    "skillPaths": [],
    "requiresNativeBinding": true,
    "routes": [
      "/eml-viewer"
    ],
    "configActions": []
  },
  "session-dashboard": {
    "resourceEntry": "native-resources.ts",
    "label": "session-dashboard",
    "name": "@rcarmo/piclaw-addon-session-dashboard",
    "entry": "index.ts",
    "events": [],
    "nativeExports": {
      "index.ts": [
        "bindSessionDashboardProjection"
      ]
    },
    "skillPaths": [],
    "requiresNativeBinding": true,
    "routes": [],
    "configActions": [
      "sessions"
    ]
  }
} as const;
export type InstalledAddonProfile = keyof typeof installedAddonProfiles;
