import { ArrowLeftIcon } from "@mdevs/icons";
import Image from "next/image";
import Link from "next/link";
import { AuthShowcaseVideo } from "@/components/auth/auth-showcase-video";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex h-dvh w-screen bg-sidebar">
      <div className="flex w-full flex-col overflow-y-auto bg-background p-8 xl:w-[540px] xl:shrink-0 xl:rounded-r-2xl xl:border-r xl:border-border/40 md:p-12">
        <Link
          className="inline-flex w-fit items-center gap-2 rounded-lg text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
          href="/site"
        >
          <ArrowLeftIcon className="size-4" />
          Revenir au site
        </Link>
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center">
          <div className="flex flex-col gap-4">
            <div className="mb-2 flex items-center gap-3">
              <Image
                alt="mAI Logo"
                className="rounded-xl shadow-md"
                height={42}
                priority
                src="/logo.png"
                width={42}
              />
              <span className="font-bold text-xl tracking-tight text-foreground">
                mAI Web
              </span>
            </div>
            {children}
          </div>
        </div>
      </div>

      <div className="hidden flex-1 flex-col overflow-hidden pl-12 xl:flex bg-sidebar/50">
        <div className="flex items-center gap-2 pt-8 text-[13px] text-muted-foreground">
          <Image
            alt="mAI"
            className="rounded-sm"
            height={18}
            src="/logo.png"
            width={18}
          />
          <span className="font-semibold text-foreground">mAI Plateforme</span>
          <span>• Intelligence Artificielle & APIs</span>
        </div>
        <div className="flex-1 pt-4">
          <AuthShowcaseVideo />
        </div>
      </div>
    </div>
  );
}
