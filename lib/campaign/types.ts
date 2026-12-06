export type CampaignTarget = {
  id: string;
  name: string;
  type: string;
  targetValue: number | null;
  currentValue: number;
  unit: string;
  progressPercent: number | null;
  status: "DORMANT" | "UNSTABLE" | "SECURED" | "NOT CONFIGURED";
};

export type CampaignTeam = {
  id: string;
  name: string;
  commander: string;
  leaderPortfolio: string;
  leaderPhotoUrl: string;
  photoUrl: string;
  logoUrl: string;
  status: string;
};

export type CampaignMember = {
  id: string;
  name: string;
  portfolio: string;
  teamId: string;
  teamName: string;
  photoUrl: string;
  isLeader: boolean;
};

export type RegistrationStats = {
  total: number;
  allocated: number;
  pending: number;
  review: number;
} | null;

export type CampaignSummary = {
  name: string;
  status: string;
  startDate: string | null;
  endDate: string | null;
  countdownTarget: string | null;
  incursionLevel: string;
};

export type TeamRanking = {
  rank: number;
  teamId: string;
  teamName: string;
  commander: string;
  points: number;
};

export type IndividualRanking = {
  rank: number;
  memberId: string;
  memberName: string;
  teamName: string;
  points: number;
  contributionCount: number;
  portfolio: string;
  photoUrl: string;
};

export type RecentContribution = {
  id: string;
  memberName: string;
  teamName: string;
  contributionType: string;
  targetName: string;
  value: number;
  unit: string;
  timestamp: string | null;
};

export type OnlineCampaignData = {
  status: "online";
  campaign: CampaignSummary;
  targets: CampaignTarget[];
  teams: CampaignTeam[];
  members: CampaignMember[];
  registrationStats: RegistrationStats;
  teamRankings: TeamRanking[];
  individualRankings: IndividualRanking[];
  recentContributions: RecentContribution[];
  verifiedContributionCount: number;
  lastUpdated: string;
  refreshIntervalSeconds: number;
};

export type OfflineCampaignData = {
  status: "offline";
  reason: "not_configured" | "unavailable";
  refreshIntervalSeconds: number;
};

export type CampaignDataResponse = OnlineCampaignData | OfflineCampaignData;

export type CampaignSheetName = "Campaign" | "Targets" | "Teams" | "Members" | "Contributions" | "Missions" | "Registration Status";
export type CampaignSheetTables = Partial<Record<CampaignSheetName, unknown[][]>>;
