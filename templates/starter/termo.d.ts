// Termo 扩展 SDK 类型声明（由 bun run codegen extension-types 自动生成，勿手改）

declare module "@termo/extension/manifest" {
  export const EXTENSION_API = 1;
  export type ExtensionManifest = {
    id: string;
    api: 1;
    version?: string;
    displayName: string | Record<string, string> & {
      default: string;
    };
    description?: string | Record<string, string> & {
      default: string;
    };
    icon?: string;
    categories?: ("productivity" | "meeting" | "developer" | "editor" | "automation" | "utility" | "other")[];
    keywords?: string[];
    platforms?: ("darwin" | "linux" | "win32")[];
    minHostVersion?: string;
    dataFormat?: string;
    activation?: "startup";
    pages?: ({
      id: string;
      title: string | Record<string, string> & {
        default: string;
      };
      entry: string;
      type?: "react" | "static";
      location: "sidebar" | "thread-sidebar" | "settings" | "floating-panel";
    })[];
    panels?: ({
      id: string;
      title: string | Record<string, string> & {
        default: string;
      };
      entry?: string;
      location: "sidebar" | "thread-sidebar" | "settings";
    })[];
    editors?: ({
      id: string;
      title?: string | Record<string, string> & {
        default: string;
      };
      entry: string;
      type?: "react" | "static";
      fileTypes: string[];
    })[];
    settings?: Record<string, {
      type: "string";
      default: string;
      description: string | Record<string, string> & {
        default: string;
      };
      enum?: string[];
      minLength?: number;
      maxLength?: number;
      pattern?: string;
    } | {
      type: "number";
      default: number;
      description: string | Record<string, string> & {
        default: string;
      };
      minimum?: number;
      maximum?: number;
      integer?: boolean;
    } | {
      type: "boolean";
      default: boolean;
      description: string | Record<string, string> & {
        default: string;
      };
    }>;
    backend?: string;
    commands?: ({
      name: string;
      description?: string | Record<string, string> & {
        default: string;
      };
    })[];
    operations?: ({
      id: string;
      title?: string | Record<string, string> & {
        default: string;
      };
      description?: string | Record<string, string> & {
        default: string;
      };
      input?: Record<string, unknown>;
      output?: Record<string, unknown>;
      requiresDesktop?: boolean;
    })[];
    hooks?: ({
      id: string;
      event: "session.beforeStart";
      onFailure?: "allow" | "reject";
      timeoutMs?: number;
    })[];
    mcpServers?: ({
      name: string;
      command: string;
      args?: string[];
      env?: Record<string, string>;
    } | {
      name: string;
      url: string;
      headers?: Record<string, string>;
    })[];
    network?: string[];
  };
  export type ExtensionCategory = "productivity" | "meeting" | "developer" | "editor" | "automation" | "utility" | "other";
  export type ExtensionId = string;
  export type ExtensionPageManifest = {
    id: string;
    title: string | Record<string, string> & {
      default: string;
    };
    entry: string;
    type?: "react" | "static";
    location: "sidebar" | "thread-sidebar" | "settings" | "floating-panel";
  };
  export type ExtensionPageType = "react" | "static";
  export type ExtensionPanelManifest = {
    id: string;
    title: string | Record<string, string> & {
      default: string;
    };
    entry?: string;
    location: "sidebar" | "thread-sidebar" | "settings";
  };
  export type ExtensionPlatform = "darwin" | "linux" | "win32";
  export type ExtensionSemver = string;
  export type ExtensionEditorManifest = {
    id: string;
    title?: string | Record<string, string> & {
      default: string;
    };
    entry: string;
    type?: "react" | "static";
    fileTypes: string[];
  };
  export type ExtensionHookEvent = "session.beforeStart";
  export type ExtensionHookFailurePolicy = "allow" | "reject";
  export type ExtensionHookManifest = {
    id: string;
    event: "session.beforeStart";
    onFailure?: "allow" | "reject";
    timeoutMs?: number;
  };
  export type ExtensionHttpMcpServer = {
    name: string;
    url: string;
    headers?: Record<string, string>;
  };
  export type ExtensionMcpServer = {
    name: string;
    command: string;
    args?: string[];
    env?: Record<string, string>;
  } | {
    name: string;
    url: string;
    headers?: Record<string, string>;
  };
  export type ExtensionStdioMcpServer = {
    name: string;
    command: string;
    args?: string[];
    env?: Record<string, string>;
  };
  export type ExtensionSettingDefinition = {
    type: "string";
    default: string;
    description: string | Record<string, string> & {
      default: string;
    };
    enum?: string[];
    minLength?: number;
    maxLength?: number;
    pattern?: string;
  } | {
    type: "number";
    default: number;
    description: string | Record<string, string> & {
      default: string;
    };
    minimum?: number;
    maximum?: number;
    integer?: boolean;
  } | {
    type: "boolean";
    default: boolean;
    description: string | Record<string, string> & {
      default: string;
    };
  };
  export type ExtensionPageLocation = "sidebar" | "thread-sidebar" | "settings" | "floating-panel";
  export type LocalizedText = string | Record<string, string> & {
    default: string;
  };
  export const NODE_MIN_VERSION = "24.0.0";
  export function defineManifest<const T extends ExtensionManifest>(manifest: T): T;
}

declare module "@termo/extension/contract" {
  export interface TSchema<T = unknown> {
    readonly "~static"?: T;
    readonly [key: string]: unknown;
  }

  export interface TOptional<S extends TSchema = TSchema> extends TSchema<Static<S> | undefined> {
    readonly "~optional": true;
  }

  export type Static<S extends TSchema> = S extends TSchema<infer T> ? T : unknown;

  type RequiredKeys<P extends Record<string, TSchema>> = {
    [K in keyof P]: P[K] extends TOptional ? never : K;
  }[keyof P];

  type OptionalKeys<P extends Record<string, TSchema>> = {
    [K in keyof P]: P[K] extends TOptional ? K : never;
  }[keyof P];

  type StaticObject<P extends Record<string, TSchema>> = {
    [K in RequiredKeys<P>]: Static<P[K]>;
  } & {
    [K in OptionalKeys<P>]?: P[K] extends TOptional<infer Inner> ? Static<Inner> : Static<P[K]>;
  };

  export const Type: {
    String(options?: Record<string, unknown>): TSchema<string>;
    Number(options?: Record<string, unknown>): TSchema<number>;
    Integer(options?: Record<string, unknown>): TSchema<number>;
    Boolean(options?: Record<string, unknown>): TSchema<boolean>;
    Null(): TSchema<null>;
    Void(): TSchema<void>;
    Unknown(): TSchema<unknown>;
    Literal<T extends string | number | boolean>(value: T): TSchema<T>;
    Optional<S extends TSchema>(schema: S): TOptional<S>;
    Array<S extends TSchema>(items: S, options?: Record<string, unknown>): TSchema<Static<S>[]>;
    Record<K extends TSchema<string>, V extends TSchema>(
      key: K,
      value: V,
      options?: Record<string, unknown>,
    ): TSchema<Record<string, Static<V>>>;
    Object<P extends Record<string, TSchema>>(
      properties: P,
      options?: Record<string, unknown>,
    ): TSchema<StaticObject<P>>;
    Union<T extends readonly TSchema[]>(schemas: [...T]): TSchema<Static<T[number]>>;
  };

  export type ExtensionContractMethod = {
    readonly input?: TSchema;
    readonly output?: TSchema;
  };

  export type ExtensionContract = Record<string, ExtensionContractMethod>;

  type SchemaValue<S extends TSchema> =
    S extends TOptional<infer Inner> ? Static<Inner> | undefined : Static<S>;

  type MethodInput<M extends ExtensionContractMethod> = M extends {
    readonly input: infer I extends TSchema;
  }
    ? SchemaValue<I>
    : void;

  type MethodOutput<M extends ExtensionContractMethod> = M extends {
    readonly output: infer O extends TSchema;
  }
    ? SchemaValue<O>
    : void;

  type IsVoidType<T> = 0 extends 1 & T ? false : [T] extends [void] ? true : false;

  type ContractClientMethod<M extends ExtensionContractMethod> =
    IsVoidType<MethodInput<M>> extends true
      ? () => Promise<MethodOutput<M>>
      : undefined extends MethodInput<M>
        ? (input?: MethodInput<M>) => Promise<MethodOutput<M>>
        : (input: MethodInput<M>) => Promise<MethodOutput<M>>;

  type ContractHandlerMethod<M extends ExtensionContractMethod> =
    IsVoidType<MethodInput<M>> extends true
      ? () => MethodOutput<M> | Promise<MethodOutput<M>>
      : (input: MethodInput<M>) => MethodOutput<M> | Promise<MethodOutput<M>>;

  export type ExtensionContractClient<C extends ExtensionContract> = {
    readonly [K in keyof C]: ContractClientMethod<C[K]>;
  };

  export type ExtensionContractHandlers<C extends ExtensionContract> = {
    readonly [K in keyof C]: ContractHandlerMethod<C[K]>;
  };

  export function defineContract<const C extends ExtensionContract>(contract: C): C;
}

declare module "@termo/extension/panel" {
  export const PANEL_ICON_NAMES: readonly ["add", "archive", "arrow-down", "arrow-left", "arrow-right", "arrow-up", "attachment", "chat", "check", "close", "code", "copy", "delete", "download", "edit", "error", "external-link", "eye", "eye-off", "file", "file-diff", "filter", "folder", "folder-open", "git-branch", "globe", "image", "inbox", "info", "link", "minus", "more", "pause", "play", "puzzle", "refresh", "search", "settings", "sparkle", "stop", "terminal", "thread", "unarchive", "warning"];
  export type PanelIconName = "add" | "archive" | "arrow-down" | "arrow-left" | "arrow-right" | "arrow-up" | "attachment" | "chat" | "check" | "close" | "code" | "copy" | "delete" | "download" | "edit" | "error" | "external-link" | "eye" | "eye-off" | "file" | "file-diff" | "filter" | "folder" | "folder-open" | "git-branch" | "globe" | "image" | "inbox" | "info" | "link" | "minus" | "more" | "pause" | "play" | "puzzle" | "refresh" | "search" | "settings" | "sparkle" | "stop" | "terminal" | "thread" | "unarchive" | "warning";
  export type PanelInputSize = "sm" | "md" | "lg";
  export type PanelInputType = "text" | "search" | "email" | "url" | "number" | "password";
  export type PanelSelectOption = {
    value: string;
    label: string;
    disabled?: boolean;
  };

  type PanelComponentPropsMap = {
    Stack: {
      gap?: "none" | "xs" | "sm" | "md" | "lg";
      align?: "start" | "center" | "end" | "stretch";
      padding?: "none" | "xs" | "sm" | "md" | "lg";
    };
    Row: {
      gap?: "none" | "xs" | "sm" | "md" | "lg";
      align?: "start" | "center" | "end" | "stretch";
      justify?: "start" | "center" | "end" | "between";
      padding?: "none" | "xs" | "sm" | "md" | "lg";
      wrap?: boolean;
    };
    Text: {
      tone?: "default" | "muted" | "faint" | "primary" | "info" | "success" | "warning" | "destructive";
      size?: "xs" | "sm" | "md" | "lg";
      weight?: "normal" | "medium" | "semibold";
    };
    Heading: {
      level?: 1 | 2 | 3;
      tone?: "default" | "muted" | "faint" | "primary" | "info" | "success" | "warning" | "destructive";
    };
    Button: {
      variant?: "default" | "secondary" | "outline" | "ghost" | "destructive";
      size?: "xs" | "sm" | "md" | "lg";
      disabled?: boolean;
      loading?: boolean;
    };
    IconButton: {
      icon: "add" | "archive" | "arrow-down" | "arrow-left" | "arrow-right" | "arrow-up" | "attachment" | "chat" | "check" | "close" | "code" | "copy" | "delete" | "download" | "edit" | "error" | "external-link" | "eye" | "eye-off" | "file" | "file-diff" | "filter" | "folder" | "folder-open" | "git-branch" | "globe" | "image" | "inbox" | "info" | "link" | "minus" | "more" | "pause" | "play" | "puzzle" | "refresh" | "search" | "settings" | "sparkle" | "stop" | "terminal" | "thread" | "unarchive" | "warning";
      label: string;
      variant?: "default" | "secondary" | "outline" | "ghost" | "destructive";
      size?: "xs" | "sm" | "md" | "lg";
      disabled?: boolean;
      loading?: boolean;
    };
    Badge: {
      tone?: "default" | "muted" | "primary" | "info" | "success" | "warning" | "destructive";
      size?: "sm" | "md" | "lg";
    };
    Card: {
      title?: string;
      description?: string;
      padding?: "none" | "xs" | "sm" | "md" | "lg";
    };
    List: {
      gap?: "none" | "xs" | "sm" | "md" | "lg";
      divided?: boolean;
    };
    ListItem: {
      title?: string;
      description?: string;
      icon?: "add" | "archive" | "arrow-down" | "arrow-left" | "arrow-right" | "arrow-up" | "attachment" | "chat" | "check" | "close" | "code" | "copy" | "delete" | "download" | "edit" | "error" | "external-link" | "eye" | "eye-off" | "file" | "file-diff" | "filter" | "folder" | "folder-open" | "git-branch" | "globe" | "image" | "inbox" | "info" | "link" | "minus" | "more" | "pause" | "play" | "puzzle" | "refresh" | "search" | "settings" | "sparkle" | "stop" | "terminal" | "thread" | "unarchive" | "warning";
      selected?: boolean;
      disabled?: boolean;
    };
    Input: {
      label: string;
      value?: string;
      placeholder?: string;
      description?: string;
      error?: string;
      type?: "text" | "search" | "email" | "url" | "number" | "password";
      size?: "sm" | "md" | "lg";
      disabled?: boolean;
      readOnly?: boolean;
      required?: boolean;
    };
    Textarea: {
      label: string;
      value?: string;
      placeholder?: string;
      description?: string;
      error?: string;
      rows?: number;
      size?: "sm" | "md" | "lg";
      disabled?: boolean;
      readOnly?: boolean;
      required?: boolean;
    };
    Switch: {
      label: string;
      checked?: boolean;
      description?: string;
      disabled?: boolean;
    };
    Checkbox: {
      label: string;
      checked?: boolean;
      description?: string;
      disabled?: boolean;
    };
    Select: {
      label: string;
      value?: string;
      options: {
        value: string;
        label: string;
        disabled?: boolean;
      }[];
      placeholder?: string;
      description?: string;
      error?: string;
      size?: "sm" | "md" | "lg";
      disabled?: boolean;
      required?: boolean;
    };
    Separator: {
      orientation?: "horizontal" | "vertical";
    };
    Progress: {
      value?: number;
      max?: number;
      label?: string;
      tone?: "default" | "info" | "success" | "warning" | "destructive";
      size?: "sm" | "md" | "lg";
    };
    Spinner: {
      size?: "xs" | "sm" | "md" | "lg";
      tone?: "default" | "muted" | "faint" | "primary" | "info" | "success" | "warning" | "destructive";
      label?: string;
    };
    EmptyState: {
      title: string;
      description?: string;
      icon?: "add" | "archive" | "arrow-down" | "arrow-left" | "arrow-right" | "arrow-up" | "attachment" | "chat" | "check" | "close" | "code" | "copy" | "delete" | "download" | "edit" | "error" | "external-link" | "eye" | "eye-off" | "file" | "file-diff" | "filter" | "folder" | "folder-open" | "git-branch" | "globe" | "image" | "inbox" | "info" | "link" | "minus" | "more" | "pause" | "play" | "puzzle" | "refresh" | "search" | "settings" | "sparkle" | "stop" | "terminal" | "thread" | "unarchive" | "warning";
    };
    Link: {
      href: string;
      tone?: "default" | "muted";
      size?: "xs" | "sm" | "md" | "lg";
    };
    Code: {
      block?: boolean;
      language?: string;
    };
    Markdown: {
      content?: string;
    };
  };

  type PanelComponentEventsMap = {
    Stack: Record<never, never>;
    Row: Record<never, never>;
    Text: Record<never, never>;
    Heading: Record<never, never>;
    Button: {
      onPress: Record<string, never>;
    };
    IconButton: {
      onPress: Record<string, never>;
    };
    Badge: Record<never, never>;
    Card: Record<never, never>;
    List: Record<never, never>;
    ListItem: {
      onPress: Record<string, never>;
    };
    Input: {
      onChange: {
        value: string;
      };
      onSubmit: {
        value: string;
      };
    };
    Textarea: {
      onChange: {
        value: string;
      };
      onSubmit: {
        value: string;
      };
    };
    Switch: {
      onChange: {
        checked: boolean;
      };
    };
    Checkbox: {
      onChange: {
        checked: boolean;
      };
    };
    Select: {
      onChange: {
        value: string;
      };
    };
    Separator: Record<never, never>;
    Progress: Record<never, never>;
    Spinner: Record<never, never>;
    EmptyState: Record<never, never>;
    Link: Record<never, never>;
    Code: Record<never, never>;
    Markdown: Record<never, never>;
  };

  export type PanelComponentName = keyof PanelComponentPropsMap;
  export type PanelComponentProps<K extends PanelComponentName> = PanelComponentPropsMap[K];
  export type PanelComponentEventName<K extends PanelComponentName> = keyof PanelComponentEventsMap[K] & string;
  export type PanelComponentEventPayload<
    K extends PanelComponentName,
    E extends PanelComponentEventName<K>,
  > = PanelComponentEventsMap[K][E];

  type PanelEventHandlers<K extends PanelComponentName> = {
    [E in PanelComponentEventName<K>]?: (
      payload: PanelComponentEventPayload<K, E>,
    ) => void | Promise<void>;
  };

  export interface PanelElement {
    type: any;
    props: any;
    key: string | null;
  }

  export type PanelElementProps<K extends PanelComponentName> = PanelComponentProps<K> &
    PanelEventHandlers<K> & {
      children?: any;
    };

  export type PanelProps = {
    panelId: string;
    threadId?: string;
  };

  export type StackProps = PanelElementProps<"Stack">;
  export type RowProps = PanelElementProps<"Row">;
  export type TextProps = PanelElementProps<"Text">;
  export type HeadingProps = PanelElementProps<"Heading">;
  export type ButtonProps = PanelElementProps<"Button">;
  export type IconButtonProps = PanelElementProps<"IconButton">;
  export type BadgeProps = PanelElementProps<"Badge">;
  export type CardProps = PanelElementProps<"Card">;
  export type ListProps = PanelElementProps<"List">;
  export type ListItemProps = PanelElementProps<"ListItem">;
  export type InputProps = PanelElementProps<"Input">;
  export type TextareaProps = PanelElementProps<"Textarea">;
  export type SwitchProps = PanelElementProps<"Switch">;
  export type CheckboxProps = PanelElementProps<"Checkbox">;
  export type SelectProps = PanelElementProps<"Select">;
  export type SeparatorProps = PanelElementProps<"Separator">;
  export type ProgressProps = PanelElementProps<"Progress">;
  export type SpinnerProps = PanelElementProps<"Spinner">;
  export type EmptyStateProps = PanelElementProps<"EmptyState">;
  export type LinkProps = PanelElementProps<"Link">;
  export type CodeProps = PanelElementProps<"Code">;
  export type MarkdownProps = PanelElementProps<"Markdown">;

  export const Stack: (props: StackProps) => PanelElement;
  export const Row: (props: RowProps) => PanelElement;
  export const Text: (props: TextProps) => PanelElement;
  export const Heading: (props: HeadingProps) => PanelElement;
  export const Button: (props: ButtonProps) => PanelElement;
  export const IconButton: (props: IconButtonProps) => PanelElement;
  export const Badge: (props: BadgeProps) => PanelElement;
  export const Card: (props: CardProps) => PanelElement;
  export const List: (props: ListProps) => PanelElement;
  export const ListItem: (props: ListItemProps) => PanelElement;
  export const Input: (props: InputProps) => PanelElement;
  export const Textarea: (props: TextareaProps) => PanelElement;
  export const Switch: (props: SwitchProps) => PanelElement;
  export const Checkbox: (props: CheckboxProps) => PanelElement;
  export const Select: (props: SelectProps) => PanelElement;
  export const Separator: (props: SeparatorProps) => PanelElement;
  export const Progress: (props: ProgressProps) => PanelElement;
  export const Spinner: (props: SpinnerProps) => PanelElement;
  export const EmptyState: (props: EmptyStateProps) => PanelElement;
  export const Link: (props: LinkProps) => PanelElement;
  export const Code: (props: CodeProps) => PanelElement;
  export const Markdown: (props: MarkdownProps) => PanelElement;
}

declare module "@termo/extension/backend" {
  import type { ExtensionManifest } from "@termo/extension/manifest";
  import type { PanelProps } from "@termo/extension/panel";
  import type { ExtensionContract, ExtensionContractHandlers } from "@termo/extension/contract";
  type ExtensionLogFields = {
    level?: "debug" | "info" | "warn" | "error";
    code?: string;
    count?: number;
    durationMs?: number;
  };
  type ExtensionInvocation = {
    desktopId?: string;
    threadId?: string;
  };
  export type SessionBeforeStartHookInput = {
    sessionKind: "gui" | "tui" | "terminal";
    provider?: "claude" | "codex" | "cursor" | "antigravity" | "bottega" | "codebuddy" | "devin" | "dsh" | "factory" | "kimi" | "opencode" | "pi" | "qoder" | "qwen";
    projectId: string;
    threadId: string;
    cwd: string;
    resume?: boolean;
    env: Record<string, string>;
    mcpServers: ({
      name: string;
      command: string;
      args?: string[];
      env?: Record<string, string>;
    } | {
      name: string;
      url: string;
      headers?: Record<string, string>;
    })[];
    appendSystemPrompt?: string;
  };
  export type SessionBeforeStartHookResult = {
    env?: Record<string, string>;
    mcpServers?: ({
      name: string;
      command: string;
      args?: string[];
      env?: Record<string, string>;
    } | {
      name: string;
      url: string;
      headers?: Record<string, string>;
    })[];
    appendSystemPrompt?: string;
  } | {
    reject: string;
  };
  export type ExtensionAgentCompleteParams = {
    prompt: string;
    system?: string;
    provider?: "claude" | "codex" | "cursor" | "antigravity" | "bottega" | "codebuddy" | "devin" | "dsh" | "factory" | "kimi" | "opencode" | "pi" | "qoder" | "qwen";
    model?: string;
  };
  export type ExtensionAgentCompleteResult = {
    text: string;
    provider: "claude" | "codex" | "cursor" | "antigravity" | "bottega" | "codebuddy" | "devin" | "dsh" | "factory" | "kimi" | "opencode" | "pi" | "qoder" | "qwen";
    model?: string;
  };
  type ExtensionCapabilityClient = {
    "operations.run": (params: {
      operationId: string;
      input?: unknown;
      desktopId?: string;
    }, options?: { signal?: AbortSignal }) => Promise<{
      result: unknown;
    }>;
    "contract.call": (params: {
      method: string;
      input?: unknown;
    }, options?: { signal?: AbortSignal }) => Promise<{
      result?: unknown;
    }>;
    "settings.get": (params: {
      key: string;
    }, options?: { signal?: AbortSignal }) => Promise<{
      value: unknown;
    }>;
    "settings.update": (params: {
      key: string;
      value?: unknown;
      reset?: boolean;
    }, options?: { signal?: AbortSignal }) => Promise<{
      value: unknown;
    }>;
    "storage.get": (params: {
      key: string;
    }, options?: { signal?: AbortSignal }) => Promise<{
      found: boolean;
      value?: unknown;
    }>;
    "storage.set": (params: {
      key: string;
      value: unknown;
    }, options?: { signal?: AbortSignal }) => Promise<{
      ok: true;
    }>;
    "storage.delete": (params: {
      key: string;
    }, options?: { signal?: AbortSignal }) => Promise<{
      deleted: boolean;
    }>;
    "extension.ping": (params: Record<string, never>, options?: { signal?: AbortSignal }) => Promise<"pong">;
    "extension.metadata": (params: Record<string, never>, options?: { signal?: AbortSignal }) => Promise<{
      id: string;
      api: 1;
      version?: string;
      displayName: string | Record<string, string> & {
        default: string;
      };
      description?: string | Record<string, string> & {
        default: string;
      };
      icon?: string;
      categories?: ("productivity" | "meeting" | "developer" | "editor" | "automation" | "utility" | "other")[];
      keywords?: string[];
      platforms?: ("darwin" | "linux" | "win32")[];
      minHostVersion?: string;
      dataFormat?: string;
      activation?: "startup";
      pages?: ({
        id: string;
        title: string | Record<string, string> & {
          default: string;
        };
        entry: string;
        type?: "react" | "static";
        location: "sidebar" | "thread-sidebar" | "settings" | "floating-panel";
      })[];
      panels?: ({
        id: string;
        title: string | Record<string, string> & {
          default: string;
        };
        entry?: string;
        location: "sidebar" | "thread-sidebar" | "settings";
      })[];
      editors?: ({
        id: string;
        title?: string | Record<string, string> & {
          default: string;
        };
        entry: string;
        type?: "react" | "static";
        fileTypes: string[];
      })[];
      settings?: Record<string, {
        type: "string";
        default: string;
        description: string | Record<string, string> & {
          default: string;
        };
        enum?: string[];
        minLength?: number;
        maxLength?: number;
        pattern?: string;
      } | {
        type: "number";
        default: number;
        description: string | Record<string, string> & {
          default: string;
        };
        minimum?: number;
        maximum?: number;
        integer?: boolean;
      } | {
        type: "boolean";
        default: boolean;
        description: string | Record<string, string> & {
          default: string;
        };
      }>;
      backend?: string;
      commands?: ({
        name: string;
        description?: string | Record<string, string> & {
          default: string;
        };
      })[];
      operations?: ({
        id: string;
        title?: string | Record<string, string> & {
          default: string;
        };
        description?: string | Record<string, string> & {
          default: string;
        };
        input?: Record<string, unknown>;
        output?: Record<string, unknown>;
        requiresDesktop?: boolean;
      })[];
      hooks?: ({
        id: string;
        event: "session.beforeStart";
        onFailure?: "allow" | "reject";
        timeoutMs?: number;
      })[];
      mcpServers?: ({
        name: string;
        command: string;
        args?: string[];
        env?: Record<string, string>;
      } | {
        name: string;
        url: string;
        headers?: Record<string, string>;
      })[];
      network?: string[];
      threadId?: string;
    }>;
    "network.request": (params: {
      url: string;
      method?: string;
      headers?: Record<string, string>;
      body?: string;
      accountId?: string;
    }, options?: { signal?: AbortSignal }) => Promise<{
      status: number;
      statusText: string;
      headers: Record<string, string>;
      body: string;
    }>;
    "theme.get": (params: Record<string, never>, options?: { signal?: AbortSignal }) => Promise<{
      colorScheme: "light" | "dark";
      variables: Record<string, string>;
    }>;
    "theme.onChange": (params: Record<string, never>, options?: { signal?: AbortSignal }) => Promise<AsyncIterableIterator<{
      colorScheme: "light" | "dark";
      variables: Record<string, string>;
    }>>;
    "document.read": (params: Record<string, never>, options?: { signal?: AbortSignal }) => Promise<{
      name: string;
      content: string;
      path: string;
      version: string;
    }>;
    "document.save": (params: {
      content: string;
      baseVersion: string;
      force?: boolean;
    }, options?: { signal?: AbortSignal }) => Promise<{
      ok: true;
      version: string;
    } | {
      ok: false;
      conflict: true;
      message: string;
    }>;
    "document.onSaveRequested": (params: Record<string, never>, options?: { signal?: AbortSignal }) => Promise<AsyncIterableIterator<{
      requestId: string;
    }>>;
    "document.saveAck": (params: {
      requestId: string;
      ok: boolean;
      error?: string;
    }, options?: { signal?: AbortSignal }) => Promise<{
      ok: true;
    }>;
    "files.pick": (params: {
      title?: string;
      filters?: {
        name: string;
        extensions: string[];
      }[];
    }, options?: { signal?: AbortSignal }) => Promise<{
      canceled: boolean;
      file?: {
        name: string;
        content: string;
        handle: string;
      };
    }>;
    "files.readPicked": (params: {
      handle: string;
    }, options?: { signal?: AbortSignal }) => Promise<{
      name: string;
      content: string;
    }>;
    "ui.openPage": (params: {
      pageId: string;
      desktopId?: string;
      threadId?: string;
    }, options?: { signal?: AbortSignal }) => Promise<{
      ok: true;
    }>;
    "ui.openDocument": (params: {
      path: string;
      desktopId?: string;
      threadId?: string;
    }, options?: { signal?: AbortSignal }) => Promise<{
      ok: true;
    }>;
    "ui.openFloatingPanel": (params: {
      panelId: string;
      options?: {
        width?: number;
        height?: number;
        anchor?: "top-right" | "bottom-right" | "bottom-center" | "bottom-left" | "top-left";
        contentProtection?: boolean;
        mode?: string;
        state?: unknown;
      };
      desktopId?: string;
      threadId?: string;
    }, options?: { signal?: AbortSignal }) => Promise<{
      ok: true;
    }>;
    "ui.updateFloatingPanel": (params: {
      panelId: string;
      mode?: string;
      state?: unknown;
      width?: number;
      height?: number;
      contentProtection?: boolean;
      desktopId?: string;
    }, options?: { signal?: AbortSignal }) => Promise<{
      ok: true;
    }>;
    "ui.closeFloatingPanel": (params: {
      panelId: string;
      desktopId?: string;
    }, options?: { signal?: AbortSignal }) => Promise<{
      ok: true;
    }>;
    "tray.setBanner": (params: {
      banner: {
        id: string;
        title: string;
        detail?: string | null;
        statusText?: string | null;
        actions: ({
          id: string;
          label: string;
          kind?: "primary" | "secondary" | "danger";
          disabled?: boolean;
          keepOpen?: boolean;
        })[];
      } | null;
      desktopId?: string;
    }, options?: { signal?: AbortSignal }) => Promise<{
      ok: true;
    }>;
    "agent.complete": (params: {
      prompt: string;
      system?: string;
      provider?: "claude" | "codex" | "cursor" | "antigravity" | "bottega" | "codebuddy" | "devin" | "dsh" | "factory" | "kimi" | "opencode" | "pi" | "qoder" | "qwen";
      model?: string;
    }, options?: { signal?: AbortSignal }) => Promise<{
      text: string;
      provider: "claude" | "codex" | "cursor" | "antigravity" | "bottega" | "codebuddy" | "devin" | "dsh" | "factory" | "kimi" | "opencode" | "pi" | "qoder" | "qwen";
      model?: string;
    }>;
    "threads.get": (params: {
      threadId: string;
    }, options?: { signal?: AbortSignal }) => Promise<{
      id: string;
      projectId: string;
      title?: string;
      archived: boolean;
    } | null>;
    "sessions.get": (params: {
      sessionId: string;
    }, options?: { signal?: AbortSignal }) => Promise<{
      id: string;
      projectId: string;
      threadId: string;
      kind: "agent" | "terminal";
      status: "idle" | "running" | "attention";
      provider?: "claude" | "codex" | "cursor" | "antigravity" | "bottega" | "codebuddy" | "devin" | "dsh" | "factory" | "kimi" | "opencode" | "pi" | "qoder" | "qwen";
      title?: string;
    } | null>;
    "sessions.list": (params: {
      scope: {
        kind: "server";
      } | {
        kind: "project";
        projectId: string;
      } | {
        kind: "thread";
        threadId: string;
      };
    }, options?: { signal?: AbortSignal }) => Promise<({
      id: string;
      projectId: string;
      threadId: string;
      kind: "agent" | "terminal";
      status: "idle" | "running" | "attention";
      provider?: "claude" | "codex" | "cursor" | "antigravity" | "bottega" | "codebuddy" | "devin" | "dsh" | "factory" | "kimi" | "opencode" | "pi" | "qoder" | "qwen";
      title?: string;
    })[]>;
    "todos.create": (params: {
      projectId: string;
      title: string;
      prompt?: string;
      preferredProvider?: "claude" | "codex" | "cursor" | "antigravity" | "bottega" | "codebuddy" | "devin" | "dsh" | "factory" | "kimi" | "opencode" | "pi" | "qoder" | "qwen";
      preferredMode?: "chat" | "terminal";
      idempotencyKey?: string;
    }, options?: { signal?: AbortSignal }) => Promise<{
      id: string;
      projectId: string;
      title: string;
      prompt: string | null;
      preferredProvider: "claude" | "codex" | "cursor" | "antigravity" | "bottega" | "codebuddy" | "devin" | "dsh" | "factory" | "kimi" | "opencode" | "pi" | "qoder" | "qwen" | null;
      preferredMode: "chat" | "terminal";
      source: "user" | "agent" | "extension";
      sourceSessionId: string | null;
      sourceInstallationId: string | null;
      sourceExtensionId: string | null;
      sourceDisplayName: string | null;
      startedThreadId: string | null;
      createdAt: number;
      updatedAt: number;
    }>;
    "credentials.get": (params: {
      key: string;
    }, options?: { signal?: AbortSignal }) => Promise<{
      found: boolean;
      value?: string;
    }>;
    "credentials.set": (params: {
      key: string;
      value: string;
    }, options?: { signal?: AbortSignal }) => Promise<{
      ok: true;
    }>;
    "credentials.delete": (params: {
      key: string;
    }, options?: { signal?: AbortSignal }) => Promise<{
      deleted: boolean;
    }>;
    "credentials.list": (params: Record<string, never>, options?: { signal?: AbortSignal }) => Promise<{
      keys: string[];
    }>;
  };
  export type ExtensionFloatingPanelOptions = {
    width?: number;
    height?: number;
    anchor?: "top-right" | "bottom-right" | "bottom-center" | "bottom-left" | "top-left";
    contentProtection?: boolean;
    mode?: string;
    state?: unknown;
  };
  export type ExtensionSessionScope = {
    kind: "server";
  } | {
    kind: "project";
    projectId: string;
  } | {
    kind: "thread";
    threadId: string;
  };
  export type ExtensionSessionStatusChangedEvent = {
    id: string;
    projectId: string;
    threadId: string;
    sessionId: string;
    sessionKind: "agent" | "terminal";
    status: "idle" | "running" | "attention";
  };
  export type ExtensionSessionSummary = {
    id: string;
    projectId: string;
    threadId: string;
    kind: "agent" | "terminal";
    status: "idle" | "running" | "attention";
    provider?: "claude" | "codex" | "cursor" | "antigravity" | "bottega" | "codebuddy" | "devin" | "dsh" | "factory" | "kimi" | "opencode" | "pi" | "qoder" | "qwen";
    title?: string;
  };
  export type ExtensionThreadSummary = {
    id: string;
    projectId: string;
    title?: string;
    archived: boolean;
  };
  export type ExtensionTrayBanner = {
    id: string;
    title: string;
    detail?: string | null;
    statusText?: string | null;
    actions: ({
      id: string;
      label: string;
      kind?: "primary" | "secondary" | "danger";
      disabled?: boolean;
      keepOpen?: boolean;
    })[];
  };
  export type ExtensionHttpMcpServer = {
    name: string;
    url: string;
    headers?: Record<string, string>;
  };
  export type ExtensionMcpServer = {
    name: string;
    command: string;
    args?: string[];
    env?: Record<string, string>;
  } | {
    name: string;
    url: string;
    headers?: Record<string, string>;
  };
  export type ExtensionStdioMcpServer = {
    name: string;
    command: string;
    args?: string[];
    env?: Record<string, string>;
  };
  export type SessionLaunchKind = "gui" | "tui" | "terminal";
  type PanelComponent = ((props: PanelProps) => unknown) | (new (props: PanelProps) => { render(): unknown });
  export type SessionBeforeStartHookHandler = (input: SessionBeforeStartHookInput) => void | SessionBeforeStartHookResult | Promise<void | SessionBeforeStartHookResult>;
  export type ServerExtensionContext = {
      /** Record a structured event under this installation in Termo diagnostics. */
      log(event: string, fields?: ExtensionLogFields): void;
      installationId: string;
      /** Stable per-installation data directory managed by the host. */
      dataDir: string;
      operations: {
          handle(id: string, handler: (input: unknown, invocation: ExtensionInvocation) => unknown | Promise<unknown>): () => void;
          run<T = unknown>(fullOperationId: string, input?: unknown, options?: {
              desktopId?: string;
          }): Promise<T>;
      };
      commands: {
          handle(name: string, handler: (args: ExtensionInvocation & {
              argv: string[];
          }) => unknown | Promise<unknown>): () => void;
      };
      panels: {
          handle(id: string, component: PanelComponent): () => void;
      };
      hooks: {
          handle(id: string, handler: SessionBeforeStartHookHandler): () => void;
      };
      ui: {
          openPage(pageId: string, options?: ExtensionInvocation): Promise<void>;
          openDocument(path: string, options?: ExtensionInvocation): Promise<void>;
          openFloatingPanel(panelId: string, options?: ExtensionFloatingPanelOptions & ExtensionInvocation): Promise<void>;
          updateFloatingPanel(panelId: string, patch: {
              mode?: string;
              state?: unknown;
              width?: number;
              height?: number;
              contentProtection?: boolean;
              desktopId?: string;
          }): Promise<void>;
          closeFloatingPanel(panelId: string, options?: {
              desktopId?: string;
          }): Promise<void>;
      };
      tray: {
          setBanner(banner: ExtensionTrayBanner | null, options?: {
              desktopId?: string;
          }): Promise<void>;
      };
      agent: {
          complete(input: ExtensionAgentCompleteParams): Promise<ExtensionAgentCompleteResult>;
      };
      threads: {
          get(threadId: string): Promise<ExtensionThreadSummary | null>;
      };
      sessions: {
          get(sessionId: string): Promise<ExtensionSessionSummary | null>;
          list(scope: ExtensionSessionScope): Promise<ExtensionSessionSummary[]>;
          onStatusChanged(scope: ExtensionSessionScope, handler: (event: ExtensionSessionStatusChangedEvent) => void | Promise<void>): () => void;
      };
      todos: {
          create: ExtensionCapabilityClient["todos.create"];
      };
      settings: {
          get<T = unknown>(key: string): Promise<T>;
          update(key: string, value: unknown): Promise<unknown>;
          reset(key: string): Promise<unknown>;
      };
      storage: {
          get<T = unknown>(key: string): Promise<T | undefined>;
          set(key: string, value: unknown): Promise<void>;
          delete(key: string): Promise<void>;
      };
      credentials: {
          get(key: string): Promise<string | undefined>;
          set(key: string, value: string): Promise<void>;
          delete(key: string): Promise<boolean>;
          list(): Promise<string[]>;
      };
      /** Declare active background work so reload and upgrade defer until all tasks end. */
      tasks: {
          begin(label?: string): () => void;
          run<T>(work: () => Promise<T> | T, label?: string): Promise<T>;
      };
      extension: {
          ping(): Promise<"pong">;
          metadata(): Promise<ExtensionManifest>;
      };
      backend: {
          handle<C extends ExtensionContract>(contract: C, handlers: ExtensionContractHandlers<C>): () => void;
      };
  };
  type Cleanup = () => void | Promise<void>;
  export type Activate = (ctx: ServerExtensionContext) => void | Cleanup | Promise<void | Cleanup>;
}

declare module "@termo/extension/page" {
  import type { ExtensionContract, ExtensionContractClient } from "@termo/extension/contract";
  export type ExtensionTheme = {
    colorScheme: "light" | "dark";
    variables: Record<string, string>;
  };
  type ExtensionPageClient = {
    "operations.run": (params: {
      operationId: string;
      input?: unknown;
      desktopId?: string;
    }, options?: { signal?: AbortSignal }) => Promise<{
      result: unknown;
    }>;
    "contract.call": (params: {
      method: string;
      input?: unknown;
    }, options?: { signal?: AbortSignal }) => Promise<{
      result?: unknown;
    }>;
    "settings.get": (params: {
      key: string;
    }, options?: { signal?: AbortSignal }) => Promise<{
      value: unknown;
    }>;
    "settings.update": (params: {
      key: string;
      value?: unknown;
      reset?: boolean;
    }, options?: { signal?: AbortSignal }) => Promise<{
      value: unknown;
    }>;
    "storage.get": (params: {
      key: string;
    }, options?: { signal?: AbortSignal }) => Promise<{
      found: boolean;
      value?: unknown;
    }>;
    "storage.set": (params: {
      key: string;
      value: unknown;
    }, options?: { signal?: AbortSignal }) => Promise<{
      ok: true;
    }>;
    "storage.delete": (params: {
      key: string;
    }, options?: { signal?: AbortSignal }) => Promise<{
      deleted: boolean;
    }>;
    "extension.ping": (params: Record<string, never>, options?: { signal?: AbortSignal }) => Promise<"pong">;
    "extension.metadata": (params: Record<string, never>, options?: { signal?: AbortSignal }) => Promise<{
      id: string;
      api: 1;
      version?: string;
      displayName: string | Record<string, string> & {
        default: string;
      };
      description?: string | Record<string, string> & {
        default: string;
      };
      icon?: string;
      categories?: ("productivity" | "meeting" | "developer" | "editor" | "automation" | "utility" | "other")[];
      keywords?: string[];
      platforms?: ("darwin" | "linux" | "win32")[];
      minHostVersion?: string;
      dataFormat?: string;
      activation?: "startup";
      pages?: ({
        id: string;
        title: string | Record<string, string> & {
          default: string;
        };
        entry: string;
        type?: "react" | "static";
        location: "sidebar" | "thread-sidebar" | "settings" | "floating-panel";
      })[];
      panels?: ({
        id: string;
        title: string | Record<string, string> & {
          default: string;
        };
        entry?: string;
        location: "sidebar" | "thread-sidebar" | "settings";
      })[];
      editors?: ({
        id: string;
        title?: string | Record<string, string> & {
          default: string;
        };
        entry: string;
        type?: "react" | "static";
        fileTypes: string[];
      })[];
      settings?: Record<string, {
        type: "string";
        default: string;
        description: string | Record<string, string> & {
          default: string;
        };
        enum?: string[];
        minLength?: number;
        maxLength?: number;
        pattern?: string;
      } | {
        type: "number";
        default: number;
        description: string | Record<string, string> & {
          default: string;
        };
        minimum?: number;
        maximum?: number;
        integer?: boolean;
      } | {
        type: "boolean";
        default: boolean;
        description: string | Record<string, string> & {
          default: string;
        };
      }>;
      backend?: string;
      commands?: ({
        name: string;
        description?: string | Record<string, string> & {
          default: string;
        };
      })[];
      operations?: ({
        id: string;
        title?: string | Record<string, string> & {
          default: string;
        };
        description?: string | Record<string, string> & {
          default: string;
        };
        input?: Record<string, unknown>;
        output?: Record<string, unknown>;
        requiresDesktop?: boolean;
      })[];
      hooks?: ({
        id: string;
        event: "session.beforeStart";
        onFailure?: "allow" | "reject";
        timeoutMs?: number;
      })[];
      mcpServers?: ({
        name: string;
        command: string;
        args?: string[];
        env?: Record<string, string>;
      } | {
        name: string;
        url: string;
        headers?: Record<string, string>;
      })[];
      network?: string[];
      threadId?: string;
    }>;
    "network.request": (params: {
      url: string;
      method?: string;
      headers?: Record<string, string>;
      body?: string;
      accountId?: string;
    }, options?: { signal?: AbortSignal }) => Promise<{
      status: number;
      statusText: string;
      headers: Record<string, string>;
      body: string;
    }>;
    "theme.get": (params: Record<string, never>, options?: { signal?: AbortSignal }) => Promise<{
      colorScheme: "light" | "dark";
      variables: Record<string, string>;
    }>;
    "theme.onChange": (params: Record<string, never>, options?: { signal?: AbortSignal }) => Promise<AsyncIterableIterator<{
      colorScheme: "light" | "dark";
      variables: Record<string, string>;
    }>>;
    "document.read": (params: Record<string, never>, options?: { signal?: AbortSignal }) => Promise<{
      name: string;
      content: string;
      path: string;
      version: string;
    }>;
    "document.save": (params: {
      content: string;
      baseVersion: string;
      force?: boolean;
    }, options?: { signal?: AbortSignal }) => Promise<{
      ok: true;
      version: string;
    } | {
      ok: false;
      conflict: true;
      message: string;
    }>;
    "document.onSaveRequested": (params: Record<string, never>, options?: { signal?: AbortSignal }) => Promise<AsyncIterableIterator<{
      requestId: string;
    }>>;
    "document.saveAck": (params: {
      requestId: string;
      ok: boolean;
      error?: string;
    }, options?: { signal?: AbortSignal }) => Promise<{
      ok: true;
    }>;
    "files.pick": (params: {
      title?: string;
      filters?: {
        name: string;
        extensions: string[];
      }[];
    }, options?: { signal?: AbortSignal }) => Promise<{
      canceled: boolean;
      file?: {
        name: string;
        content: string;
        handle: string;
      };
    }>;
    "files.readPicked": (params: {
      handle: string;
    }, options?: { signal?: AbortSignal }) => Promise<{
      name: string;
      content: string;
    }>;
  };
  export function connectPageHost(): Promise<ExtensionPageClient>;
  export function getTheme(): {
      colorScheme: "dark" | "light";
      variables: Record<string, string>;
  };
  export function onThemeChange(handler: (theme: ExtensionTheme) => void): () => void;
  export function useTheme(): {
      colorScheme: "dark" | "light";
      variables: Record<string, string>;
  };
  export function ping(): Promise<"pong">;
  export function getMetadata(): Promise<{
      id: string;
      api: 1;
      version?: string | undefined;
      displayName: string | (Record<string, string> & {
          default: string;
      });
      description?: string | (Record<string, string> & {
          default: string;
      }) | undefined;
      icon?: string | undefined;
      categories?: ("automation" | "developer" | "editor" | "meeting" | "other" | "productivity" | "utility")[] | undefined;
      keywords?: string[] | undefined;
      platforms?: ("darwin" | "linux" | "win32")[] | undefined;
      minHostVersion?: string | undefined;
      dataFormat?: string | undefined;
      activation?: "startup" | undefined;
      pages?: {
          id: string;
          title: string | (Record<string, string> & {
              default: string;
          });
          entry: string;
          type?: "react" | "static" | undefined;
          location: "floating-panel" | "settings" | "sidebar" | "thread-sidebar";
      }[] | undefined;
      panels?: {
          id: string;
          title: string | (Record<string, string> & {
              default: string;
          });
          entry?: string | undefined;
          location: "settings" | "sidebar" | "thread-sidebar";
      }[] | undefined;
      editors?: {
          id: string;
          title?: string | (Record<string, string> & {
              default: string;
          }) | undefined;
          entry: string;
          type?: "react" | "static" | undefined;
          fileTypes: string[];
      }[] | undefined;
      settings?: Record<string, {
          type: "string";
          default: string;
          description: string | (Record<string, string> & {
              default: string;
          });
          enum?: string[] | undefined;
          minLength?: number | undefined;
          maxLength?: number | undefined;
          pattern?: string | undefined;
      } | {
          type: "number";
          default: number;
          description: string | (Record<string, string> & {
              default: string;
          });
          minimum?: number | undefined;
          maximum?: number | undefined;
          integer?: boolean | undefined;
      } | {
          type: "boolean";
          default: boolean;
          description: string | (Record<string, string> & {
              default: string;
          });
      }> | undefined;
      backend?: string | undefined;
      commands?: {
          name: string;
          description?: string | (Record<string, string> & {
              default: string;
          }) | undefined;
      }[] | undefined;
      operations?: {
          id: string;
          title?: string | (Record<string, string> & {
              default: string;
          }) | undefined;
          description?: string | (Record<string, string> & {
              default: string;
          }) | undefined;
          input?: Record<string, unknown> | undefined;
          output?: Record<string, unknown> | undefined;
          requiresDesktop?: boolean | undefined;
      }[] | undefined;
      hooks?: {
          id: string;
          event: "session.beforeStart";
          onFailure?: "allow" | "reject" | undefined;
          timeoutMs?: number | undefined;
      }[] | undefined;
      mcpServers?: ({
          name: string;
          command: string;
          args?: string[] | undefined;
          env?: Record<string, string> | undefined;
      } | {
          name: string;
          url: string;
          headers?: Record<string, string> | undefined;
      })[] | undefined;
      network?: string[] | undefined;
      threadId?: string | undefined;
  }>;
  export const settings: {
      get<T = unknown>(key: string): Promise<T>;
      update(key: string, value: unknown): Promise<unknown>;
      reset(key: string): Promise<unknown>;
  };
  export const storage: {
      get<T = unknown>(key: string): Promise<T | undefined>;
      set(key: string, value: unknown): Promise<void>;
      delete(key: string): Promise<void>;
  };
  export const operations: {
      run<T = unknown>(fullOperationId: string, input?: unknown): Promise<T>;
  };
  export const network: {
      request(url: string, options?: Omit<Parameters<ExtensionPageClient["network.request"]>[0], "url">): Promise<{
          status: number;
          statusText: string;
          headers: Record<string, string>;
          body: string;
      }>;
  };
  export function createBackendClient<C extends ExtensionContract>(contract: C): ExtensionContractClient<C>;
  export const document: {
      read(): Promise<{
          name: string;
          content: string;
          path: string;
          version: string;
      }>;
      save(input: Parameters<ExtensionPageClient["document.save"]>[0]): Promise<{
          ok: true;
          version: string;
      } | {
          ok: false;
          conflict: true;
          message: string;
      }>;
      onSaveRequested(handler: () => void | Promise<void>): () => void;
  };
  /** Picked contents are UTF-8 text or a data URL for binary assets. */
  export const files: {
      pick(options?: Parameters<ExtensionPageClient["files.pick"]>[0]): Promise<{
          name: string;
          content: string;
          handle: string;
      } | null>;
      read(handle: string): Promise<{
          name: string;
          content: string;
      }>;
  };
}

declare module "@termo/extension/ui" {
  import type { ComponentPropsWithRef, JSX, ReactElement, ReactNode } from "react";
  import type { PanelIconName } from "@termo/extension/panel";
  type ButtonProps = ComponentPropsWithRef<"button"> & {
      variant?: "primary" | "secondary" | "outline" | "ghost" | "destructive" | "destructive-soft" | "link";
      size?: "default" | "sm" | "xs" | "lg" | "icon" | "icon-sm" | "icon-xs";
      loading?: boolean;
  };
  export function Button({ variant, ...props }: ButtonProps): JSX.Element;
  export function Input(props: ComponentPropsWithRef<"input">): JSX.Element;
  type ToggleProps = {
      "aria-label": string;
      checked?: boolean;
      defaultChecked?: boolean;
      onCheckedChange?: (checked: boolean) => void;
      disabled?: boolean;
      name?: string;
      className?: string;
  };
  export function Checkbox(props: ToggleProps): JSX.Element;
  export function Switch(props: ToggleProps): JSX.Element;
  type SelectProps = {
      "aria-label": string;
      options: readonly {
          value: string;
          label: string;
          disabled?: boolean;
      }[];
      value: string;
      onValueChange: (value: string) => void;
      disabled?: boolean;
      className?: string;
  };
  export function Select({ options, value, onValueChange, disabled, className, ...props }: SelectProps): JSX.Element;
  type SliderProps = {
      "aria-label": string;
      min?: number;
      max?: number;
      step?: number;
      value: number;
      onValueChange: (value: number) => void;
      className?: string;
  };
  export function Slider({ "aria-label": label, onValueChange, ...props }: SliderProps): JSX.Element;
  type SearchFieldProps = {
      "aria-label": string;
      placeholder?: string;
      value: string;
      onValueChange: (value: string) => void;
  };
  export function SearchField({ value, onValueChange, ...props }: SearchFieldProps): JSX.Element;

  type BadgeProps = {
      variant?: "secondary" | "error" | "info" | "outline" | "success" | "warning";
      children: ReactNode;
      className?: string;
  };
  export function Badge({ variant, ...props }: BadgeProps): JSX.Element;
  type EmptyStateProps = {
      icon?: ReactNode;
      title: string;
      description?: string;
      children?: ReactNode;
  };
  export function EmptyState({ icon, title, description, children }: EmptyStateProps): JSX.Element;
  export function Spinner({ label }: {
      label?: string;
  }): JSX.Element;
  export function ToastProvider({ children }: {
      children: ReactNode;
  }): JSX.Element;
  export function toast(title: string, type?: "info" | "success" | "warning" | "error"): void;

  export type IconName = PanelIconName | "key" | "microphone";
  export function Icon({ name, size }: {
      name: IconName;
      size?: number;
  }): JSX.Element;


  type ScrollAreaProps = {
      children: ReactNode;
      className?: string;
      contentClassName?: string;
      orientation?: "vertical" | "horizontal" | "both";
  };
  export function ScrollArea({ orientation, ...props }: ScrollAreaProps): JSX.Element;
  export function SplitView({ sidebar, children }: {
      sidebar: ReactNode;
      children: ReactNode;
  }): JSX.Element;
  type SidebarProps = {
      title: string;
      actions?: ReactNode;
      search?: ReactNode;
      children: ReactNode;
  };
  export function Sidebar({ title, actions, search, children }: SidebarProps): JSX.Element;
  export function List({ children, "aria-label": label, }: {
      children: ReactNode;
      "aria-label": string;
  }): JSX.Element;
  type ListItemProps = ComponentPropsWithRef<"button"> & {
      selected?: boolean;
  };
  export function ListItem({ selected, className, ...props }: ListItemProps): JSX.Element;

  type PopoverProps = {
      trigger: ReactElement;
      open?: boolean;
      onOpenChange?: (open: boolean) => void;
      align?: "start" | "center" | "end";
      children: ReactNode;
      "aria-label": string;
  };
  export function Popover({ trigger, open, onOpenChange, align, children, "aria-label": label, }: PopoverProps): JSX.Element;
  type DialogProps = {
      title: string;
      description?: string;
      open: boolean;
      onOpenChange: (open: boolean) => void;
      children?: ReactNode;
      actions?: ReactNode;
  };
  export function Dialog({ title, description, open, onOpenChange, children, actions }: DialogProps): JSX.Element;
  type DropdownMenuProps = {
      trigger: ReactElement;
      items: readonly {
          id: string;
          label: string;
          onClick: () => void;
          disabled?: boolean;
          destructive?: boolean;
      }[];
  };
  export function DropdownMenu({ trigger, items }: DropdownMenuProps): JSX.Element;
  export function Tooltip({ label, children }: {
      label: string;
      children: ReactElement;
  }): JSX.Element;

}
