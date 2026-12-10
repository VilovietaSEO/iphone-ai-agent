"""Verify the shipped Action Button shortcut with the macOS archive tools."""

from pathlib import Path
import plistlib
import struct
import subprocess
from tempfile import TemporaryDirectory


FIXTURE = Path(__file__).resolve().parent
ROOT = FIXTURE.parents[1]
SOURCE = FIXTURE / "Ask-iPhone-Agent.plist"
SIGNED = ROOT / "docs" / "shortcuts" / "Ask iPhone Agent.shortcut"


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def contents_of_shortcut(path):
    data = path.read_bytes()
    require(data.startswith(b"AEA1") and len(data) >= 12, "Expected a signed Apple Archive.")
    header_length = struct.unpack_from("<I", data, 8)[0]
    header = plistlib.loads(data[12:12 + header_length])
    with TemporaryDirectory(prefix="iphone-agent-shortcut-") as directory:
        working = Path(directory)
        certificate = working / "certificate.der"
        public_key = working / "certificate.pub"
        payload = working / "payload.aa"
        certificate.write_bytes(header["SigningCertificateChain"][0])
        with public_key.open("wb") as stream:
            subprocess.run(["/usr/bin/openssl", "x509", "-inform", "DER", "-in", certificate,
                            "-pubkey", "-noout"], stdout=stream, check=True)
        subprocess.run(["/usr/bin/aea", "decrypt", "-i", path, "-o", payload,
                        "-sign-pub", public_key], check=True)
        names = subprocess.check_output(["/usr/bin/aa", "list", "-i", payload], text=True)
        require(names.split() == ["Shortcut.wflow"], "Unexpected files in the shortcut archive.")
        subprocess.run(["/usr/bin/aa", "extract", "-i", payload, "-d", working], check=True)
        return plistlib.loads((working / "Shortcut.wflow").read_bytes())


workflow = contents_of_shortcut(SIGNED)
require(workflow == plistlib.loads(SOURCE.read_bytes()), "Signed workflow differs from its source.")
steps = workflow["WFWorkflowActions"]
names = [step["WFWorkflowActionIdentifier"].rsplit(".", 1)[-1] for step in steps]
require(names == ["dictatetext", "conditional", "sendmessage", "conditional", "conditional"],
        "Expected dictation and one Send Message action inside a conditional.")
params = [step["WFWorkflowActionParameters"] for step in steps]
require([params[index]["WFControlFlowMode"] for index in (1, 3, 4)] == [0, 1, 2] and
        len({params[index]["GroupingIdentifier"] for index in (1, 3, 4)}) == 1 and
        params[1]["WFCondition"] == 100, "Expected the send branch to require text.")
condition_input = params[1]["WFInput"]["Variable"]["Value"]
message_input = params[2]["WFSendMessageContent"]["Value"]["attachmentsByRange"]["{0, 1}"]
require(condition_input["OutputUUID"] == message_input["OutputUUID"] == params[0]["UUID"],
        "The condition and message must both use the spoken text.")
require(params[2].get("ShowWhenRun") is True, "The signed workflow must show the compose sheet.")
require("WFSendMessageActionRecipients" not in params[2], "The signed workflow has a preset recipient.")
questions = workflow["WFWorkflowImportQuestions"]
require(len(questions) == 1 and questions[0]["ActionIndex"] == 2 and
        questions[0]["ParameterKey"] == "WFSendMessageActionRecipients",
        "The import question must set the recipient of the exact Send Message action.")
print("Signed Action Button shortcut matches source and requires review in Messages.")
