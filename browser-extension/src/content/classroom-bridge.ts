// Advertise the installed connector only to the local TaskPilot page.
document.documentElement.dataset.taskpilotClassroom = chrome.runtime.id;
document.documentElement.dataset.taskpilotClassroomVersion = chrome.runtime.getManifest().version;
