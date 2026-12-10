"""Check that the signed Share Area shortcut matches the reviewed action graph."""

from pathlib import Path
import plistlib
import struct
import subprocess
from tempfile import TemporaryDirectory


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def unpack(path):
    data = path.read_bytes()
    require(data.startswith(b"AEA1") and len(data) >= 12, "Expected a signed Apple Archive.")
    header_size = struct.unpack_from("<I", data, 8)[0]
    header = plistlib.loads(data[12:12 + header_size])
    with TemporaryDirectory(prefix="iphone-agent-share-area-") as directory:
        root = Path(directory)
        cert, public_key, archive = (root / name for name in ("certificate.der", "certificate.pub", "payload.aa"))
        cert.write_bytes(header["SigningCertificateChain"][0])
        with public_key.open("wb") as output:
            subprocess.run(["/usr/bin/openssl", "x509", "-inform", "DER", "-in", cert, "-pubkey", "-noout"],
                           stdout=output, check=True)
        subprocess.run(["/usr/bin/aea", "decrypt", "-i", path, "-o", archive, "-sign-pub", public_key], check=True)
        files = subprocess.check_output(["/usr/bin/aa", "list", "-i", archive], text=True).split()
        require(files == ["Shortcut.wflow"], "The archive must only contain the workflow.")
        subprocess.run(["/usr/bin/aa", "extract", "-i", archive, "-d", root], check=True)
        return plistlib.loads((root / files[0]).read_bytes())


fixture = Path(__file__).resolve().parent
source = fixture / "Share-Area-with-iPhone-Agent.plist"
signed = fixture.parents[1] / "docs" / "shortcuts" / "Share Area with iPhone Agent.shortcut"
workflow = unpack(signed)
require(workflow == plistlib.loads(source.read_bytes()), "Signed artifact differs from its source.")

actions = workflow["WFWorkflowActions"]
names = [action["WFWorkflowActionIdentifier"].removeprefix("is.workflow.actions.") for action in actions]
require(names == ["ask", "conditional", "getcurrentlocation", "date", "format.date", "properties.locations",
                  "conditional", "properties.locations", "sendmessage", "conditional", "conditional"],
        "Unexpected shortcut action.")
params = [action["WFWorkflowActionParameters"] for action in actions]
for condition, end, upstream in [(1, 10, 0), (6, 9, 5)]:
    start = params[condition]
    require(start["WFControlFlowMode"] == 0 and start["WFCondition"] == 100 and
            start["WFInput"]["Variable"]["Value"]["OutputUUID"] == params[upstream]["UUID"] and
            params[end]["WFControlFlowMode"] == 2 and params[end]["GroupingIdentifier"] == start["GroupingIdentifier"],
            "Location collection and sending must require both the request and a city.")
require(params[3]["WFDateActionMode"] == "Current Date" and params[4]["WFDateFormatStyle"] == "ISO 8601" and
        params[4]["WFISO8601IncludeTime"] and
        params[4]["WFDate"]["Value"]["attachmentsByRange"]["{0, 1}"]["OutputUUID"] == params[3]["UUID"],
        "Expected the current date and time of the draft.")
require([params[index]["WFContentItemPropertyName"] for index in (5, 7)] == ["City", "State"],
        "Only city and region can reach the draft.")
message = params[8]
require(message.get("ShowWhenRun") is True and "WFSendMessageActionRecipients" not in message,
        "The Messages action must ask for review and have no preset recipient.")
inputs = message["WFSendMessageContent"]["Value"]["attachmentsByRange"]
require({value["OutputUUID"] for value in inputs.values()} == {params[index]["UUID"] for index in (0, 4, 5, 7)},
        "The draft must use only the request, date, city and state.")
draft = message["WFSendMessageContent"]["Value"]["string"]
require(draft == "\ufffc\n\nApproximate area for this request only: \ufffc, \ufffc\nShortcut draft prepared at \ufffc.",
        "The signed draft must retain the one-time area footer recognized by the Messages worker.")
require(set(inputs) == {f"{{{index}, 1}}" for index, character in enumerate(draft) if character == "\ufffc"},
        "Draft variables must still point to their placeholders after label edits.")
questions = workflow["WFWorkflowImportQuestions"]
require(len(questions) == 1 and questions[0]["ActionIndex"] == 8 and
        questions[0]["ParameterKey"] == "WFSendMessageActionRecipients", "The only import choice must be the recipient.")
print("Signed Share Area shortcut matches its source and requires review in Messages.")
