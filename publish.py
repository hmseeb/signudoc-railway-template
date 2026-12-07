#!/usr/bin/env python3
"""Publish the template in Auromations. The stored name must already be final: the slug is minted
from the name the template was CREATED with (upsert.py sends it in the first templateUpsertConfig)."""
import json, pathlib, sys
sys.path.insert(0, str(pathlib.Path("~/.claude/skills/create-template-for-railway/scripts").expanduser()))
import rw  # noqa: E402

HERE = pathlib.Path(__file__).parent
WS = "fc4796db-2c6c-4354-a564-d4a1d900af53"
TID = (HERE / "template-id").read_text().strip()
NAME = json.loads((HERE / "template.json").read_text())["name"]
DESC = "DocuSign alternative: send PDFs for e-signature, with reminders and audit"
ICON = "https://raw.githubusercontent.com/NYLLON-SOFTWARE/SignuDoc/v0.9.7/src/app/icon.svg"
assert len(DESC) <= 75 and chr(0x2014) not in DESC, len(DESC)
# Already published 2026-12-08 as signudoc-official-release; do not re-run (re-publishing mints a suffixed slug).
sys.exit("already published: use upsert.py for config, templateUpsertSettings for name/icon/description")

readme = (HERE / "TEMPLATE_OVERVIEW.md").read_text()
assert chr(0x2014) not in readme

rw.gql("mutation($id:String!,$i:TemplateUpsertSettingsInput!){templateUpsertSettings(id:$id,input:$i){id}}",
       {"id": TID, "i": {"workspaceId": WS, "name": NAME, "image": ICON, "description": DESC}}, internal=True)
got = rw.gql("query($id:String!){template(id:$id){name}}", {"id": TID})["template"]["name"]
assert got == NAME, got
r = rw.gql("mutation($id:String!,$i:TemplatePublishInput!){templatePublish(id:$id,input:$i){id code status}}",
           {"id": TID, "i": {"workspaceId": WS, "category": "Other", "description": DESC, "image": ICON,
                             "readme": readme}})
print(r)
