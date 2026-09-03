export type RunOrigin = {
  fromBotId?: string;
  stack?: string[];
  groupId?: string;
  parentId?: string;
  skillId?: string;
  mentions?: string[];
  everyone?: boolean;
  forceApproval?: boolean;
};

export const runOrigin = new Map<string, RunOrigin>();
