import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { FreshBooksClient } from '../freshbooks/client.js';

export function registerTimeEntryTools(server: McpServer, getClient: () => FreshBooksClient) {
  server.tool(
    'list_time_entries',
    'List FreshBooks time entries with optional filters.',
    {
      page: z.number().int().positive().optional().describe('Page number (default: 1)'),
      per_page: z.number().int().positive().max(100).optional().describe('Results per page (default: 25)'),
      project_id: z.number().int().positive().optional().describe('Filter by project ID'),
      client_id: z.number().int().positive().optional().describe('Filter by client ID'),
      identity_id: z.number().int().positive().optional().describe('Filter by team member (identity) ID'),
      started_from: z.string().optional().describe('Filter entries starting on or after this ISO 8601 datetime'),
      started_to: z.string().optional().describe('Filter entries starting on or before this ISO 8601 datetime'),
      billed: z.boolean().optional().describe('Filter by billed status'),
      billable: z.boolean().optional().describe('Filter by billable status'),
      include_team: z.boolean().optional().describe('If true, returns time entries for all team members (requires owner/admin role). Default: false.'),
    },
    async (opts) => {
      const result = await getClient().listTimeEntries(opts);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
  );

  server.tool(
    'get_time_entry',
    'Get a specific FreshBooks time entry by its ID.',
    {
      time_entry_id: z.number().int().positive().describe('The time entry ID'),
    },
    async ({ time_entry_id }) => {
      const entry = await getClient().getTimeEntry(time_entry_id);
      return {
        content: [{ type: 'text', text: JSON.stringify(entry, null, 2) }],
      };
    }
  );

  server.tool(
    'create_time_entry',
    'Log a time entry against a FreshBooks project, or without a project for internal time.',
    {
      project_id: z.number().int().positive().optional().describe('The project to log time against. Omit for internal (project-less) time.'),
      duration: z.number().int().positive().describe('Duration in seconds (e.g. 3600 for 1 hour)'),
      started_at: z.string().describe('Start time as an ISO 8601 datetime string (e.g. "2024-01-15T09:00:00Z")'),
      note: z.string().optional().describe('Description of work done'),
      service_id: z.number().int().positive().optional().describe('Service ID to associate with this time entry'),
      task_id: z.number().int().positive().optional().describe('Task ID within the project'),
      client_id: z.number().int().positive().optional().describe('The client the project bills to. Usually omit it: it is resolved from the project, or from earlier entries on that project when the role cannot read projects. Pass it to override that, or to seed a project with no entries yet.'),
      billable: z.boolean().optional().describe('Whether this time is billable (default: true)'),
      is_logged: z.boolean().optional().describe('Whether the time entry is logged (as opposed to a timer still running)'),
    },
    async ({ project_id, duration, started_at, note, service_id, task_id, client_id, billable, is_logged }) => {
      const client = getClient();

      // Project-less time has no client by design. A project entry usually needs one,
      // or FreshBooks files it as internal time against this business — but a project
      // that genuinely has no client is a legitimate case, not a failure to look it up.
      let resolvedClientId = client_id;
      if (project_id && !resolvedClientId) {
        const resolution = await client.resolveProjectClient(project_id);
        if (resolution.status === 'unknown') {
          throw new Error(
            `Could not resolve the client for project ${project_id}: this account cannot read the project, ` +
            `and no earlier time entry on it carries a client yet. Pass client_id to log against this project. ` +
            `Creating the entry without one would file it as internal time.`
          );
        }
        // 'none' leaves it undefined: the project really is clientless.
        if (resolution.status === 'resolved') resolvedClientId = resolution.clientId;
      }

      const entry = await client.createTimeEntry({
        project_id,
        duration,
        started_at,
        note,
        service_id,
        task_id,
        billable,
        is_logged: is_logged ?? true,
        client_id: resolvedClientId,
      });

      // Seed from what the API accepted, never from what was merely requested: a
      // rejected client_id must not become the cached answer for later entries.
      if (entry.project_id && entry.client_id) {
        client.rememberProjectClient(entry.project_id, entry.client_id);
      }
      return {
        content: [{ type: 'text', text: JSON.stringify(entry, null, 2) }],
      };
    }
  );

  server.tool(
    'update_time_entry',
    'Update an existing FreshBooks time entry.',
    {
      time_entry_id: z.number().int().positive().describe('The time entry ID to update'),
      duration: z.number().int().positive().optional().describe('New duration in seconds'),
      started_at: z.string().optional().describe('New start time as an ISO 8601 datetime string'),
      note: z.string().optional().describe('Updated note / work description'),
      service_id: z.number().int().positive().optional().describe('Updated service ID to associate with this entry'),
      task_id: z.number().int().positive().optional().describe('Updated task ID within the project'),
      client_id: z.number().int().positive().optional().describe('Updated client ID. Use this to backfill the client on entries that were created without one.'),
      billable: z.boolean().optional().describe('Whether this time is billable'),
      is_logged: z.boolean().optional().describe('Whether the time entry is fully logged (as opposed to a running timer)'),
    },
    async ({ time_entry_id, ...body }) => {
      const entry = await getClient().updateTimeEntry(time_entry_id, body);
      return {
        content: [{ type: 'text', text: JSON.stringify(entry, null, 2) }],
      };
    }
  );

  server.tool(
    'delete_time_entry',
    'Delete a FreshBooks time entry.',
    {
      time_entry_id: z.number().int().positive().describe('The time entry ID to delete'),
    },
    async ({ time_entry_id }) => {
      await getClient().deleteTimeEntry(time_entry_id);
      return {
        content: [{ type: 'text', text: `Time entry ${time_entry_id} has been deleted.` }],
      };
    }
  );
}
