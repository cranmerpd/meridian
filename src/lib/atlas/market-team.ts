import roster from "@/data/odb-roster.json";

export type MarketPerson = {
  name: string;
  role: string;
  email: string;
};

export type MarketLead = MarketPerson & {
  missing?: boolean;
  team: MarketPerson[];
};

export type MarketTeam = {
  id: string;
  note?: string;
  leads: MarketLead[];
};

const teams = roster as MarketTeam[];
const byId = new Map(teams.map((team) => [team.id, team]));

export function marketTeam(id: string | null | undefined): MarketTeam | null {
  if (!id) return null;
  return byId.get(id) ?? null;
}

export function leaderShort(id: string): string {
  const team = byId.get(id);
  if (!team) return "";
  return team.leads
    .map((lead) => lead.name.split(" ").at(-1) ?? lead.name)
    .join(", ");
}
