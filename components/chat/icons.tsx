import {
  CircleCheckIcon,
  FileTextIcon,
  HistoryIcon,
  Loader2Icon,
  Maximize2Icon,
  ArrowUpIcon as MdevsArrowUpIcon,
  BotIcon as MdevsBotIcon,
  ChevronDownIcon as MdevsChevronDownIcon,
  CodeIcon as MdevsCodeIcon,
  CopyIcon as MdevsCopyIcon,
  CpuIcon as MdevsCpuIcon,
  DownloadIcon as MdevsDownloadIcon,
  EyeIcon as MdevsEyeIcon,
  FileIcon as MdevsFileIcon,
  GlobeIcon as MdevsGlobeIcon,
  HomeIcon as MdevsHomeIcon,
  ImageIcon as MdevsImageIcon,
  InfoIcon as MdevsInfoIcon,
  LineChartIcon as MdevsLineChartIcon,
  LockIcon as MdevsLockIcon,
  MenuIcon as MdevsMenuIcon,
  MoreHorizontalIcon as MdevsMoreHorizontalIcon,
  PaperclipIcon as MdevsPaperclipIcon,
  PlayIcon as MdevsPlayIcon,
  PlusIcon as MdevsPlusIcon,
  SparklesIcon as MdevsSparklesIcon,
  TerminalIcon as MdevsTerminalIcon,
  UploadIcon as MdevsUploadIcon,
  UserIcon as MdevsUserIcon,
  MessageSquareIcon,
  PanelLeftIcon,
  PenLineIcon,
  Redo2Icon,
  ScrollTextIcon,
  Share2Icon,
  SquareIcon,
  SquarePenIcon,
  SquareTerminalIcon,
  Trash2Icon,
  TriangleIcon,
  Undo2Icon,
  XIcon,
} from "@mdevs/icons";
import type { SVGProps } from "react";

type IconSizeProps = { size?: number } & SVGProps<SVGSVGElement>;

export const BotIcon = ({ size = 16, ...props }: IconSizeProps) => (
  <MdevsBotIcon aria-hidden size={size} {...props} />
);

export const UserIcon = ({ size = 16, ...props }: IconSizeProps) => (
  <MdevsUserIcon aria-hidden size={size} {...props} />
);

export const HomeIcon = ({ size = 16 }: { size?: number }) => (
  <MdevsHomeIcon aria-hidden size={size} />
);

export const FileIcon = ({ size = 16 }: { size?: number }) => (
  <MdevsFileIcon aria-hidden size={size} />
);

export const LoaderIcon = ({ size = 16 }: { size?: number }) => (
  <Loader2Icon aria-hidden size={size} />
);

export const UploadIcon = ({ size = 16 }: { size?: number }) => (
  <MdevsUploadIcon aria-hidden size={size} />
);

export const MenuIcon = ({ size = 16 }: { size?: number }) => (
  <MdevsMenuIcon aria-hidden size={size} />
);

export const PencilEditIcon = ({ size = 16 }: { size?: number }) => (
  <SquarePenIcon aria-hidden size={size} />
);

export const TrashIcon = ({ size = 16 }: { size?: number }) => (
  <Trash2Icon aria-hidden size={size} />
);

export const InfoIcon = ({ size = 16 }: { size?: number }) => (
  <MdevsInfoIcon aria-hidden size={size} />
);

export const ArrowUpIcon = ({ size = 16, ...props }: IconSizeProps) => (
  <MdevsArrowUpIcon aria-hidden size={size} {...props} />
);

export const StopIcon = ({ className, size = 16, ...props }: IconSizeProps) => (
  <SquareIcon
    aria-hidden
    className={className ? `fill-current ${className}` : "fill-current"}
    size={size}
    {...props}
  />
);

export const PaperclipIcon = ({ size = 16, ...props }: IconSizeProps) => (
  <MdevsPaperclipIcon aria-hidden size={size} {...props} />
);

export const MoreHorizontalIcon = ({ size = 16 }: { size?: number }) => (
  <MdevsMoreHorizontalIcon aria-hidden size={size} />
);

export const MessageIcon = ({ size = 16 }: { size?: number }) => (
  <MessageSquareIcon aria-hidden size={size} />
);

export const CrossIcon = ({ size = 16 }: { size?: number }) => (
  <XIcon aria-hidden size={size} />
);

export const CrossSmallIcon = ({ size = 16 }: { size?: number }) => (
  <XIcon aria-hidden size={size} />
);

export const CpuIcon = ({ size = 16 }: { size?: number }) => (
  <MdevsCpuIcon aria-hidden size={size} />
);

export const SummarizeIcon = ({ size = 16 }: { size?: number }) => (
  <FileTextIcon aria-hidden size={size} />
);

export const SidebarLeftIcon = ({ size = 16 }: { size?: number }) => (
  <PanelLeftIcon aria-hidden size={size} />
);

export const PlusIcon = ({ size = 16 }: { size?: number }) => (
  <MdevsPlusIcon aria-hidden size={size} />
);

export const CopyIcon = ({ size = 16 }: { size?: number }) => (
  <MdevsCopyIcon aria-hidden size={size} />
);

export const ChevronDownIcon = ({ size = 16 }: { size?: number }) => (
  <MdevsChevronDownIcon aria-hidden size={size} />
);

export const SparklesIcon = ({ size = 16 }: { size?: number }) => (
  <MdevsSparklesIcon aria-hidden size={size} />
);

export const CheckCircleFillIcon = ({ size = 16 }: { size?: number }) => (
  <CircleCheckIcon aria-hidden size={size} />
);

export const GlobeIcon = ({ size = 16 }: { size?: number }) => (
  <MdevsGlobeIcon aria-hidden size={size} />
);

export const LockIcon = ({ size = 16 }: { size?: number }) => (
  <MdevsLockIcon aria-hidden size={size} />
);

export const EyeIcon = ({ size = 16 }: { size?: number }) => (
  <MdevsEyeIcon aria-hidden size={size} />
);

export const ShareIcon = ({ size = 16 }: { size?: number }) => (
  <Share2Icon aria-hidden size={size} />
);

export const CodeIcon = ({ size = 16 }: { size?: number }) => (
  <MdevsCodeIcon aria-hidden size={size} />
);

export const PlayIcon = ({ size = 16 }: { size?: number }) => (
  <MdevsPlayIcon aria-hidden size={size} />
);

export const TerminalWindowIcon = ({ size = 16 }: { size?: number }) => (
  <SquareTerminalIcon aria-hidden size={size} />
);

export const TerminalIcon = ({ size = 16 }: { size?: number }) => (
  <MdevsTerminalIcon aria-hidden size={size} />
);

export const ImageIcon = ({ size = 16 }: { size?: number }) => (
  <MdevsImageIcon aria-hidden size={size} />
);

export const FullscreenIcon = ({ size = 16 }: { size?: number }) => (
  <Maximize2Icon aria-hidden size={size} />
);

export const DownloadIcon = ({ size = 16 }: { size?: number }) => (
  <MdevsDownloadIcon aria-hidden size={size} />
);

export const LineChartIcon = ({ size = 16 }: { size?: number }) => (
  <MdevsLineChartIcon aria-hidden size={size} />
);

export const UndoIcon = ({ size = 16 }: { size?: number }) => (
  <Undo2Icon aria-hidden size={size} />
);

export const RedoIcon = ({ size = 16 }: { size?: number }) => (
  <Redo2Icon aria-hidden size={size} />
);

export const DeltaIcon = ({ size = 16 }: { size?: number }) => (
  <TriangleIcon aria-hidden size={size} />
);

export const PenIcon = ({ size = 16 }: { size?: number }) => (
  <PenLineIcon aria-hidden size={size} />
);

export const ClockRewind = ({ size = 16 }: { size?: number }) => (
  <HistoryIcon aria-hidden size={size} />
);

export const LogsIcon = ({ size = 16 }: { size?: number }) => (
  <ScrollTextIcon aria-hidden size={size} />
);
