#!/usr/bin/env python3
"""
Builds Folio's two ready-made Shortcuts, already filled in, as unsigned .shortcut files:

  Folio · Bank SMS      Get Contents of URL › POST JSON { text: Shortcut Input }
  Folio · Apple Wallet  Get Contents of URL › POST JSON { amount, merchant, card, text } from the Wallet tap

Each asks one question while it's being added: "Paste your Folio link" (Folio copies it first).
iPhones only open signed shortcuts, so sign these once on a Mac (scripts/sign-shortcuts.sh) and
put the signed files in public/shortcuts/. Run: python3 scripts/make_shortcuts.py
"""
import plistlib, os

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "shortcuts", "unsigned")
LINK_PLACEHOLDER = "https://folio-ivory-six.vercel.app/api/ingest/{kind}/PASTE-YOUR-LINK"
OBJ = "￼"  # where a variable sits inside a text field

def text(s):
    return {"Value": {"string": s, "attachmentsByRange": {}}, "WFSerializationType": "WFTextTokenString"}

def input_var(prop=None):
    att = {"Type": "ExtensionInput"}
    if prop:
        att["Aggrandizements"] = [{"Type": "WFPropertyVariableAggrandizement", "PropertyName": prop}]
    return {"Value": {"string": OBJ, "attachmentsByRange": {"{0, 1}": att}}, "WFSerializationType": "WFTextTokenString"}

def field(key, value):
    return {"WFItemType": 0, "WFKey": text(key), "WFValue": value}

def shortcut(kind, fields, glyph, color, inputs):
    post = {
        "WFWorkflowActionIdentifier": "is.workflow.actions.downloadurl",
        "WFWorkflowActionParameters": {
            "WFURL": LINK_PLACEHOLDER.format(kind=kind),
            "WFHTTPMethod": "POST",
            "WFHTTPBodyType": "JSON",
            "ShowHeaders": False,
            "WFJSONValues": {"Value": {"WFDictionaryFieldValueItems": fields}, "WFSerializationType": "WFDictionaryFieldValue"},
        },
    }
    return {
        "WFWorkflowClientVersion": "2302.0.4",
        "WFWorkflowMinimumClientVersion": 900,
        "WFWorkflowMinimumClientVersionString": "900",
        "WFWorkflowIcon": {"WFWorkflowIconStartColor": color, "WFWorkflowIconGlyphNumber": glyph},
        "WFWorkflowTypes": [],
        "WFWorkflowHasOutputFallback": False,
        "WFWorkflowHasShortcutInputVariables": True,
        "WFWorkflowInputContentItemClasses": inputs,
        "WFWorkflowOutputContentItemClasses": [],
        "WFWorkflowNoInputBehavior": {"Name": "WFWorkflowNoInputBehaviorAskForInput", "Parameters": {}},
        "WFQuickActionSurfaces": [],
        "WFWorkflowImportQuestions": [{
            "ActionIndex": 0, "Category": "Parameter", "ParameterKey": "WFURL",
            "Text": "Paste your Folio link. Folio copied it for you.", "DefaultValue": "",
        }],
        "WFWorkflowActions": [post],
    }

FILES = {
    "Folio Bank SMS": shortcut("sms", [field("text", input_var())], 61440, 431817727, ["WFStringContentItem"]),
    # A Wallet tap gives Amount, Merchant and the card; the whole input is sent as text too, as a fallback.
    # Started by "When I receive a notification from Wallet": the notification's title is the card,
    # the subtitle the shop, the body the amount. Folio joins them; the whole input goes as text too.
    "Folio Apple Wallet": shortcut("wallet", [
        field("title", input_var("Title")), field("subtitle", input_var("Subtitle")),
        field("body", input_var("Body")), field("text", input_var()),
    ], 59446, 4282601983, ["WFStringContentItem", "WFGenericFileContentItem"]),
}

os.makedirs(OUT, exist_ok=True)
for name, data in FILES.items():
    with open(os.path.join(OUT, f"{name}.shortcut"), "wb") as f:
        plistlib.dump(data, f, fmt=plistlib.FMT_BINARY)
    print("wrote", f"public/shortcuts/unsigned/{name}.shortcut")
