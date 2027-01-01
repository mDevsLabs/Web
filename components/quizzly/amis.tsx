"use client";

import {
  CheckIcon,
  GiftIcon,
  PlusIcon,
  ShieldIcon,
  SparklesIcon,
  TrophyIcon,
  UsersIcon,
  XIcon,
  ZapIcon,
} from "@mdevs/icons";
import { Badge, Button, Input } from "@mdevs/ui/primitives";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { useResumeQuizzly } from "@/components/quizzly/shell";
import { fetcher } from "@/lib/utils";

type SocialUser = {
  avatarUrl: string | null;
  displayName: string;
  userId: string;
  username: string;
  weeklyXp: number;
};

type SocialData = {
  challenges: Array<{
    challenger: SocialUser;
    challengerScore: number | null;
    createdAt: string;
    id: string;
    isChallenger: boolean;
    opponent: SocialUser;
    opponentScore: number | null;
    quizId: string;
    quizTitle: string;
    status: string;
    winnerId: string | null;
  }>;
  friends: Array<SocialUser & { friendshipId: string }>;
  gifts: Array<{
    createdAt: string;
    from: SocialUser;
    id: string;
    itemId: string;
    itemLabel: string;
    message: string | null;
    priceGems: number;
    to: SocialUser;
  }>;
  incomingRequests: Array<
    SocialUser & { createdAt: string; friendshipId: string }
  >;
  outgoingRequests: Array<
    SocialUser & { createdAt: string; friendshipId: string }
  >;
  privateLeagues: Array<{
    id: string;
    inviteCode: string;
    isOwner: boolean;
    members: SocialUser[];
    name: string;
  }>;
};

export function AmisQuizzly() {
  const resume = useResumeQuizzly();
  const { data, isLoading, mutate } = useSWR<SocialData>(
    "/api/quizzly/amis",
    fetcher
  );
  const [identifiant, setIdentifiant] = useState("");
  const [leagueName, setLeagueName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [challengeFriend, setChallengeFriend] = useState("");
  const [challengeQuiz, setChallengeQuiz] = useState("6e/francais/01/u1/q01");
  const [busy, setBusy] = useState(false);

  async function callApi(payload: unknown, successMessage: string) {
    setBusy(true);
    try {
      const res = await fetch("/api/quizzly/amis", {
        body: JSON.stringify(payload),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const body = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!res.ok) {
        toast.error(body?.message || "Action impossible.");
        return;
      }
      toast.success(successMessage);
      await Promise.all([mutate(), resume.mutate()]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mx-auto flex max-w-4xl flex-col gap-6 p-4 sm:p-6">
      <div className="surface-card flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-info">
            <UsersIcon className="size-4" />
            <span>Espace Social Quizzly</span>
          </div>
          <h1 className="text-2xl font-semibold">
            Amis, Défis 1v1 &amp; Ligues privées
          </h1>
          <p className="text-xs text-muted-foreground">
            Ajoutez vos camarades, envoyez des cadeaux depuis la boutique et
            créez des classements entre amis.
          </p>
        </div>
        <Link className="chip" data-active="true" href="/quizzly/boutique">
          <GiftIcon className="size-3.5" />
          <span>Offrir un cadeau</span>
        </Link>
      </div>

      {/* Ajouter un ami */}
      <div className="surface-card flex flex-col gap-3">
        <h2 className="text-sm font-semibold">Ajouter un camarade</h2>
        <div className="flex flex-wrap gap-2">
          <Input
            className="flex-1 min-w-52"
            onChange={(e) => setIdentifiant(e.target.value)}
            placeholder="@username ou e-mail de votre ami"
            value={identifiant}
          />
          <Button
            disabled={busy || !identifiant.trim()}
            onClick={() =>
              void callApi(
                { action: "request", identifiant },
                "Demande d'ami envoyée !"
              ).then(() => setIdentifiant(""))
            }
            type="button"
          >
            <PlusIcon className="size-4" />
            <span>Ajouter</span>
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="surface-card text-xs text-muted-foreground">
          Chargement de votre espace social…
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Demandes reçues & Amis */}
          <div className="flex flex-col gap-4">
            {(data?.incomingRequests.length ?? 0) > 0 && (
              <div className="surface-card flex flex-col gap-3 border-info/30">
                <h2 className="text-sm font-semibold">
                  Demandes reçues ({data?.incomingRequests.length})
                </h2>
                <ul className="flex flex-col gap-2">
                  {data?.incomingRequests.map((req) => (
                    <li
                      className="flex items-center justify-between gap-2 rounded-xl border border-border/60 p-3 text-xs"
                      key={req.friendshipId}
                    >
                      <div>
                        <p className="font-semibold">{req.displayName}</p>
                        <p className="text-muted-foreground">@{req.username}</p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button
                          disabled={busy}
                          onClick={() =>
                            void callApi(
                              {
                                action: "respond",
                                decision: "accept",
                                friendshipId: req.friendshipId,
                              },
                              `${req.displayName} ajouté à vos amis !`
                            )
                          }
                          size="sm"
                          type="button"
                        >
                          <CheckIcon className="size-3.5" />
                        </Button>
                        <Button
                          disabled={busy}
                          onClick={() =>
                            void callApi(
                              {
                                action: "respond",
                                decision: "decline",
                                friendshipId: req.friendshipId,
                              },
                              "Demande refusée."
                            )
                          }
                          size="sm"
                          type="button"
                          variant="ghost"
                        >
                          <XIcon className="size-3.5" />
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="surface-card flex flex-col gap-3">
              <h2 className="text-sm font-semibold">
                Mes amis ({data?.friends.length ?? 0})
              </h2>
              {(data?.friends.length ?? 0) === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Aucun ami pour le moment. Envoyez une invitation ci-dessus !
                </p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {data?.friends.map((f) => (
                    <li
                      className="flex items-center justify-between gap-2 rounded-xl border border-border/60 p-3 text-xs"
                      key={f.userId}
                    >
                      <div>
                        <p className="font-semibold">{f.displayName}</p>
                        <p className="text-muted-foreground">
                          {f.username ? `@${f.username} · ` : ""}
                          {f.weeklyXp} XP cette semaine
                        </p>
                      </div>
                      <Button
                        disabled={busy}
                        onClick={() =>
                          void callApi(
                            {
                              action: "respond",
                              decision: "remove",
                              friendshipId: f.friendshipId,
                            },
                            "Ami retiré."
                          )
                        }
                        size="sm"
                        type="button"
                        variant="ghost"
                      >
                        Retirer
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Cadeaux récents */}
            <div className="surface-card flex flex-col gap-3">
              <h2 className="text-sm font-semibold">Cadeaux échangés</h2>
              {(data?.gifts.length ?? 0) === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Aucun cadeau pour l&apos;instant. Visitez la boutique pour
                  offrir un booster ou un cadre !
                </p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {data?.gifts.slice(0, 6).map((g) => (
                    <li
                      className="rounded-xl border border-border/60 p-3 text-xs"
                      key={g.id}
                    >
                      <p className="font-semibold">
                        {g.from.displayName} → {g.to.displayName} :{" "}
                        {g.itemLabel}
                      </p>
                      {g.message && (
                        <p className="mt-1 text-muted-foreground">
                          « {g.message} »
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Défis 1v1 & Ligues privées */}
          <div className="flex flex-col gap-4">
            <div className="surface-card flex flex-col gap-3">
              <h2 className="text-sm font-semibold flex items-center gap-1.5">
                <ZapIcon className="size-4 text-warning" />
                <span>Défis 1v1 entre amis</span>
              </h2>
              {(data?.friends.length ?? 0) > 0 && (
                <div className="flex flex-col gap-2 rounded-xl border border-border/60 p-3">
                  <select
                    className="field-input text-xs"
                    onChange={(e) => setChallengeFriend(e.target.value)}
                    value={challengeFriend}
                  >
                    <option value="">Choisir un ami à défier…</option>
                    {data?.friends.map((f) => (
                      <option key={f.userId} value={f.userId}>
                        {f.displayName}
                      </option>
                    ))}
                  </select>
                  <Input
                    className="text-xs"
                    onChange={(e) => setChallengeQuiz(e.target.value)}
                    placeholder="ID quiz (ex: 6e/francais/01/u1/q01)"
                    value={challengeQuiz}
                  />
                  <Button
                    disabled={busy || !challengeFriend || !challengeQuiz.trim()}
                    onClick={() =>
                      void callApi(
                        {
                          action: "challenge",
                          opponentId: challengeFriend,
                          quizId: challengeQuiz.trim(),
                        },
                        "Défi 1v1 lancé !"
                      )
                    }
                    size="sm"
                    type="button"
                  >
                    <SparklesIcon className="size-3.5" />
                    <span>Lancer un défi</span>
                  </Button>
                </div>
              )}

              {(data?.challenges.length ?? 0) === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Aucun défi 1v1 en cours.
                </p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {data?.challenges.map((c) => (
                    <li
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 p-3 text-xs"
                      key={c.id}
                    >
                      <div>
                        <p className="font-semibold">
                          {c.challenger.displayName} vs {c.opponent.displayName}
                        </p>
                        <p className="text-muted-foreground">{c.quizTitle}</p>
                        <p className="text-muted-foreground">
                          Scores : {c.challengerScore ?? "—"} /{" "}
                          {c.opponentScore ?? "—"}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge
                          tone={c.status === "completed" ? "success" : "accent"}
                        >
                          {c.status === "completed" ? "Terminé" : "En cours"}
                        </Badge>
                        <Link
                          className="chip py-1 text-[11px]"
                          data-active="true"
                          href={`/quizzly/quiz/${c.quizId}`}
                        >
                          Jouer
                        </Link>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Ligues privées */}
            <div className="surface-card flex flex-col gap-3">
              <h2 className="text-sm font-semibold flex items-center gap-1.5">
                <TrophyIcon className="size-4 text-q-level" />
                <span>Ligues privées</span>
              </h2>
              <div className="flex flex-wrap gap-2">
                <Input
                  className="flex-1 min-w-36 text-xs"
                  onChange={(e) => setLeagueName(e.target.value)}
                  placeholder="Nom de ligue privée"
                  value={leagueName}
                />
                <Button
                  disabled={busy || leagueName.trim().length < 2}
                  onClick={() =>
                    void callApi(
                      { action: "create_league", name: leagueName },
                      "Ligue privée créée !"
                    ).then(() => setLeagueName(""))
                  }
                  size="sm"
                  type="button"
                >
                  Créer
                </Button>
              </div>
              <div className="flex flex-wrap gap-2">
                <Input
                  className="flex-1 min-w-36 text-xs"
                  onChange={(e) => setJoinCode(e.target.value)}
                  placeholder="Code (ex: LGP-AB12CD)"
                  value={joinCode}
                />
                <Button
                  disabled={busy || joinCode.trim().length < 3}
                  onClick={() =>
                    void callApi(
                      { action: "join_league", inviteCode: joinCode },
                      "Ligue privée rejointe !"
                    ).then(() => setJoinCode(""))
                  }
                  size="sm"
                  type="button"
                  variant="soft"
                >
                  Rejoindre
                </Button>
              </div>

              {data?.privateLeagues.map((lg) => (
                <div
                  className="rounded-xl border border-border/60 p-3 text-xs flex flex-col gap-2"
                  key={lg.id}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{lg.name}</span>
                    <Badge tone="neutral">
                      <ShieldIcon className="size-3" /> {lg.inviteCode}
                    </Badge>
                  </div>
                  <ol className="flex flex-col gap-1">
                    {lg.members.map((m, idx) => (
                      <li
                        className="flex items-center justify-between text-[11px]"
                        key={m.userId}
                      >
                        <span>
                          #{idx + 1} {m.displayName}
                        </span>
                        <span className="font-medium text-q-level">
                          {m.weeklyXp} XP
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
