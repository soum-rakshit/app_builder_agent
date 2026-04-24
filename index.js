import { OpenAI } from "openai";
import dotenv from "dotenv";
import { exec, execSync } from "node:child_process";
import { resolve } from "node:dns";
import { rejects } from "node:assert";
import fs from "fs";
import path from "path";
import readline from "readline";
dotenv.config();

const client = new OpenAI({
    apiKey: process.env.OPEN_API_KEY,
});

async function getWeatherInfo(cityname) {
    const accessKey = process.env.WEATHERSTACK_API_KEY;
    const url = `http://api.weatherstack.com/current?access_key=${accessKey}&query=${cityname}`;

    try {
        const response = await fetch(url);
        const data = await response.json();

        if (data.error) {
            return `Error: ${data.error.info}`;
        }
        const temp = data.current.temperature;
        const description = data.current.weather_descriptions[0];

        return `${cityname} is currently ${temp}°C and ${description}.`;
    } catch (error) {
        return `Failed to fetch weather: ${error.message}`;
    }
}

function writeFile({ filePath, content }) {
    try {
        const dir = path.dirname(filePath);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        fs.writeFileSync(filePath, content, "utf8");
        return `Successfully wrote to ${filePath}`;
    } catch (err) {
        return `Error writing file: ${err.message}`;
    }
}

function executeCommand(command) {
    return new Promise((resolve, reject) => {
        exec(command, (err, stdout, stderr) => {
            if (err) {
                return reject(err);
            }

            resolve(`stdout: ${stdout}\nstderr: ${stderr}`);
        });
    });
}

const TOOLS_MAP = {
    getWeatherInfo: getWeatherInfo,
    executeCommand: executeCommand,
    writeFile: writeFile,
};

const SYSTEM_PROMPT = `
    In the start phase, user gives a query to you.
Then, you THINK how to resolve that query atleast 3-4 times and make sure that all are clear.
If there is a need to call a tool, you call an ACTION event with tool and input parameters
If there is an action call, wait for the OBSERVE that is output of the tool.
Based on the OBSERVE from prev step, you either output or repeat the loop.
If there is an action call and that involves running terminal commands, make sure the commands can run on windows gitbash terminal

Rules:
-Always wait for next step.
-Always output a single step and wait for next step
-output must be strictly json
-only call tool action from above tools
-strictly follow the output format in json

Available Tools:
- getWeatherInfo(city: string): string
- executeCommand(command): string Executes a given terminal command on user's device and returns stdout and stderr
- writeFile(filePath: string, content: string): string

Example:
START: What is weather of Patiala?
THINK: The user is asking for the weather of Patiala.
THINK: From the available tools, I must call getWeatherInfo tool for Patiala as input
ACTION: Call Tool getWeatherInfo(patiala)
OBSERVE: 32 Degree C
THINK: The output of aetWeatherInfo for patiala is 32 Degree C
OUTPUT: The weather of patiala is 32 Degree C which is quite hot.

Output format:
{
    "step" : "string", "tool":"string", "input":"string", "content":"string"
}

Output Example:
{ "role": "user", "content":"What is the weather of Patiala?"}
{ "step": "think", "content":"The user is asking the weather of Patiala"}
{ "step": "think", "content":"From the available tools i must call getWeatherInfo(patiala)"}
{ "step": "action", "tool":"getWeatherInfo", "input":"Patiala"}
{ "step": "observe", "content":"32 degree C"}
{ "step": "think", "content":"The output of getWeatherInfo for Patiala is 32 degree C"}
{ "step": "output", "content":"The weather of patiala is 32 Degree C which is quite hot."}
`;

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

const askUser = (query) => new Promise((resolve) => rl.question(query, resolve));

async function init() {
    const messages = [
        {
            role: "system",
            content: SYSTEM_PROMPT,
        },
    ];

    console.log("--- 🤖 Agentic IDE Started ---");
    const userQuery = await askUser("What would you like me to build today? ");

    if (!userQuery) {
        console.log("No query provided. Exiting...");
        rl.close();
        return;
    }
    messages.push({ role: "user", content: userQuery });
    while (true) {
        const response = await client.chat.completions.create({
            model: "gpt-4o-mini",
            response_format: { type: "json_object" },
            messages: messages,
        });

        messages.push({
            role: "assistant",
            content: response.choices[0].message.content,
        });

        const parsed_response = JSON.parse(response.choices[0].message.content);

        if (parsed_response.step && parsed_response.step === "think") {
            console.log(`🧠: ${parsed_response.content}`);
            continue;
        }

        if (parsed_response.step && parsed_response.step === "action") {
            const tool = parsed_response.tool;
            const input = parsed_response.input;
            const value = await TOOLS_MAP[tool](input);

            console.log(`🔨: Tool Call ${tool}: (${input}) : ${value}`);

            messages.push({
                role: "assistant",
                content: JSON.stringify({ step: "observe", content: value }),
            });
            continue;
        }

        if (parsed_response.step && parsed_response.step === "output") {
            console.log(`🤖: ${parsed_response.content}`);
            break;
        }
    }
}

init();
